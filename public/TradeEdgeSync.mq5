//+------------------------------------------------------------------+
//|                                              TradeEdgeSync.mq5   |
//|  Auto-logs closed trades from MT5 into TradeEdge, with a chart.   |
//|                                                                  |
//|  Easy setup (download this file from TradeEdge → Accounts →      |
//|  Add account → Connect MetaTrader 5; WebhookURL and LinkToken    |
//|  are already filled in):                                         |
//|  1. MetaEditor → open file → Compile (F7)                        |
//|  2. MT5 → Tools → Options → Expert Advisors → check              |
//|    "Allow WebRequest for listed URL" and add your site address.   |
//|  3. Drag onto any chart, turn on Algo Trading. Done.             |
//|                                                                  |
//|  It never opens, changes or closes a trade. It reads closed      |
//|  trades, the stops on open ones, and price history.              |
//|                                                                  |
//|  Legacy setup (no LinkToken): fill SecretKey, UserId, AccountId. |
//+------------------------------------------------------------------+
#property copyright "TradeEdge"
#property version   "2.00"
#property strict

input string WebhookURL   = "https://your-app.vercel.app/api/mt5";
input string LinkToken    = "";   // pre-filled when downloaded from TradeEdge → Connect MT5
input string SecretKey    = "";   // legacy mode only
input string UserId       = "";   // legacy mode only
input string AccountId    = "";   // legacy mode only
input int    BackfillDays = 30;   // history to sync on start (0 = off)
input bool   SendCharts   = true; // send the candles around each trade

#define TICK_SECONDS       5
#define HEARTBEAT_SECONDS  60
#define CHECK_SECONDS      900     // look for charts that can now be finished
#define CHECK_DAYS         14
#define BARS_BEFORE        90
#define MAX_TRADE_BARS     150
#define MAX_AFTER_BARS     300
#define MAX_CHART_TRIES    40

// A closing deal waiting to be sent, or whose candles are waiting to be sent.
struct Job
{
   ulong    ticket;
   int      tries;
   datetime next;          // local time of the next attempt
   bool     onlyIfComplete; // the first half is already saved: send again only when finished
};

Job      gDeals[];
Job      gCharts[];
bool     gBackfilled   = false;
datetime gConnectedAt  = 0;
datetime gLastBeat     = 0;
datetime gLastCheck    = 0;

bool UsingToken() { return StringLen(LinkToken) > 0; }
bool Configured() { return UsingToken() || (StringLen(SecretKey) > 0 && StringLen(UserId) > 0 && StringLen(AccountId) > 0); }
string SyncKey()  { return UsingToken() ? LinkToken : SecretKey; }

//+------------------------------------------------------------------+
//| Time and number helpers                                          |
//+------------------------------------------------------------------+
// Broker time minus UTC, in seconds. Rounded to a half hour so clock drift never shifts a trade.
int GmtOffset()
{
   double raw = (double)((long)TimeTradeServer() - (long)TimeGMT());
   return (int)(MathRound(raw / 1800.0) * 1800);
}

long ToUtc(datetime serverTime) { return (long)serverTime - GmtOffset(); }

string IsoUtc(datetime serverTime)
{
   MqlDateTime t; TimeToStruct((datetime)ToUtc(serverTime), t);
   return StringFormat("%04d-%02d-%02dT%02d:%02d:%02dZ", t.year, t.mon, t.day, t.hour, t.min, t.sec);
}

string Price(double v, int digits) { return DoubleToString(v, digits); }

string JsonText(string s)
{
   StringReplace(s, "\\", "");
   StringReplace(s, "\"", "");
   return s;
}

int DigitsOf(string symbol)
{
   long d = 0;
   if(SymbolInfoInteger(symbol, SYMBOL_DIGITS, d) && d > 0) return (int)d;
   return 5;
}

//+------------------------------------------------------------------+
//| Job queues                                                       |
//+------------------------------------------------------------------+
void AddJob(Job &queue[], ulong ticket, bool onlyIfComplete, int delaySeconds)
{
   int n = ArraySize(queue);
   for(int i = 0; i < n; i++) if(queue[i].ticket == ticket) return;
   ArrayResize(queue, n + 1, 64);
   queue[n].ticket = ticket;
   queue[n].tries = 0;
   queue[n].next = TimeLocal() + delaySeconds;
   queue[n].onlyIfComplete = onlyIfComplete;
}

void DropJob(Job &queue[], int index)
{
   int n = ArraySize(queue);
   for(int i = index; i < n - 1; i++) queue[i] = queue[i + 1];
   ArrayResize(queue, n - 1, 64);
}

//+------------------------------------------------------------------+
//| The stop you started with                                        |
//|                                                                  |
//| MT5 only keeps the stop as it was at entry and at close. A stop  |
//| added after a market order, then moved to breakeven, is gone     |
//| from history. So remember the first stop seen on each open trade.|
//+------------------------------------------------------------------+
string MemoryKey(string what, long positionId) { return "TradeEdge_" + what + "_" + (string)positionId; }

bool OnLossSide(bool isLong, double entry, double sl)
{
   return sl > 0 && (isLong ? sl < entry : sl > entry);
}

void RememberFirst(string what, long positionId, double value)
{
   string key = MemoryKey(what, positionId);
   // Reading it also keeps it alive: MT5 forgets terminal variables unused for 4 weeks.
   if(GlobalVariableCheck(key)) { GlobalVariableGet(key); return; }
   if(value > 0) GlobalVariableSet(key, value);
}

double Remembered(string what, long positionId)
{
   string key = MemoryKey(what, positionId);
   return GlobalVariableCheck(key) ? GlobalVariableGet(key) : 0.0;
}

void WatchOpenPositions()
{
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(PositionGetTicket(i) == 0) continue;
      long   id     = PositionGetInteger(POSITION_IDENTIFIER);
      bool   isLong = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY;
      double entry  = PositionGetDouble(POSITION_PRICE_OPEN);
      double sl     = PositionGetDouble(POSITION_SL);
      // A first stop already at breakeven says nothing about the risk you took.
      RememberFirst("SL", id, OnLossSide(isLong, entry, sl) ? sl : 0.0);
      RememberFirst("TP", id, PositionGetDouble(POSITION_TP));
   }
}

//+------------------------------------------------------------------+
//| Everything known about one closed deal                           |
//+------------------------------------------------------------------+
struct ClosedDeal
{
   ulong    ticket;
   long     positionId;
   string   symbol;
   bool     isLong;
   datetime openTime;
   datetime closeTime;
   double   entry;
   double   exit;
   double   stop;          // the stop you started with
   double   stopAtClose;
   double   target;
   double   volume;
   double   positionVolume;
   double   gross;
   double   commission;    // this close plus its share of the entry cost
   double   swap;
   string   reason;
};

string ReasonName(long reason)
{
   if(reason == DEAL_REASON_SL) return "sl";
   if(reason == DEAL_REASON_TP) return "tp";
   if(reason == DEAL_REASON_SO) return "so";
   if(reason == DEAL_REASON_CLIENT || reason == DEAL_REASON_MOBILE || reason == DEAL_REASON_WEB) return "manual";
   if(reason == DEAL_REASON_EXPERT) return "expert";
   return "other";
}

// Changes the selected history, so collect tickets first and read deals after.
bool ReadDeal(ulong ticket, ClosedDeal &d)
{
   if(!HistoryDealSelect(ticket)) return false;
   long entryType = HistoryDealGetInteger(ticket, DEAL_ENTRY);
   if(entryType != DEAL_ENTRY_OUT && entryType != DEAL_ENTRY_OUT_BY) return false;

   d.ticket      = ticket;
   d.positionId  = HistoryDealGetInteger(ticket, DEAL_POSITION_ID);
   d.symbol      = HistoryDealGetString(ticket, DEAL_SYMBOL);
   // A sell deal closes a long.
   d.isLong      = HistoryDealGetInteger(ticket, DEAL_TYPE) == DEAL_TYPE_SELL;
   d.closeTime   = (datetime)HistoryDealGetInteger(ticket, DEAL_TIME);
   d.openTime    = d.closeTime;
   d.exit        = HistoryDealGetDouble(ticket, DEAL_PRICE);
   d.volume      = HistoryDealGetDouble(ticket, DEAL_VOLUME);
   d.stopAtClose = HistoryDealGetDouble(ticket, DEAL_SL);
   d.gross       = HistoryDealGetDouble(ticket, DEAL_PROFIT);
   d.swap        = HistoryDealGetDouble(ticket, DEAL_SWAP);
   d.commission  = HistoryDealGetDouble(ticket, DEAL_COMMISSION) + HistoryDealGetDouble(ticket, DEAL_FEE);
   d.reason      = ReasonName(HistoryDealGetInteger(ticket, DEAL_REASON));
   d.entry = 0; d.positionVolume = 0;
   double tpAtClose = HistoryDealGetDouble(ticket, DEAL_TP);
   double slAtEntry = 0, tpAtEntry = 0, entryCost = 0, weighted = 0;

   if(HistorySelectByPosition(d.positionId))
   {
      int n = HistoryDealsTotal();
      for(int i = 0; i < n; i++)
      {
         ulong t = HistoryDealGetTicket(i);
         if(HistoryDealGetInteger(t, DEAL_ENTRY) != DEAL_ENTRY_IN) continue;
         double v = HistoryDealGetDouble(t, DEAL_VOLUME);
         if(d.positionVolume == 0)
         {
            d.openTime = (datetime)HistoryDealGetInteger(t, DEAL_TIME);
            d.isLong   = HistoryDealGetInteger(t, DEAL_TYPE) == DEAL_TYPE_BUY;
            slAtEntry  = HistoryDealGetDouble(t, DEAL_SL);
            tpAtEntry  = HistoryDealGetDouble(t, DEAL_TP);
         }
         d.positionVolume += v;
         weighted  += v * HistoryDealGetDouble(t, DEAL_PRICE);
         entryCost += HistoryDealGetDouble(t, DEAL_COMMISSION) + HistoryDealGetDouble(t, DEAL_FEE);
      }
   }
   if(d.positionVolume > 0)
   {
      d.entry = weighted / d.positionVolume;
      // A partial close carries only its share of what the entry cost.
      d.commission += entryCost * MathMin(1.0, d.volume / d.positionVolume);
   }

   double seenStop = Remembered("SL", d.positionId), seenTarget = Remembered("TP", d.positionId);
   if(OnLossSide(d.isLong, d.entry, slAtEntry))          d.stop = slAtEntry;
   else if(OnLossSide(d.isLong, d.entry, seenStop))      d.stop = seenStop;
   else if(OnLossSide(d.isLong, d.entry, d.stopAtClose)) d.stop = d.stopAtClose;
   else                                                  d.stop = 0;
   d.target = tpAtEntry > 0 ? tpAtEntry : (seenTarget > 0 ? seenTarget : tpAtClose);
   return true;
}

string DealJson(const ClosedDeal &d)
{
   int dg = DigitsOf(d.symbol);
   string j = "{";
   j += "\"ticket\":" + (string)d.ticket + ",";
   j += "\"positionId\":" + (string)d.positionId + ",";
   j += "\"symbol\":\"" + JsonText(d.symbol) + "\",";
   j += "\"direction\":\"" + (d.isLong ? "long" : "short") + "\",";
   j += "\"openTimeUtc\":\"" + IsoUtc(d.openTime) + "\",";
   j += "\"closeTimeUtc\":\"" + IsoUtc(d.closeTime) + "\",";
   if(d.entry > 0)       j += "\"entry\":" + Price(d.entry, dg) + ",";
   j += "\"exit\":" + Price(d.exit, dg) + ",";
   if(d.stop > 0)        j += "\"stopLoss\":" + Price(d.stop, dg) + ",";
   if(d.stopAtClose > 0) j += "\"stopAtClose\":" + Price(d.stopAtClose, dg) + ",";
   if(d.target > 0)      j += "\"takeProfit\":" + Price(d.target, dg) + ",";
   j += "\"volume\":" + DoubleToString(d.volume, 4) + ",";
   j += "\"positionVolume\":" + DoubleToString(d.positionVolume, 4) + ",";
   j += "\"reason\":\"" + d.reason + "\",";
   j += "\"grossProfit\":" + DoubleToString(d.gross, 2) + ",";
   j += "\"commission\":" + DoubleToString(d.commission, 2) + ",";
   j += "\"swap\":" + DoubleToString(d.swap, 2) + ",";
   j += "\"profit\":" + DoubleToString(d.gross + d.commission + d.swap, 2);
   j += "}";
   return j;
}

//+------------------------------------------------------------------+
//| Candles around a trade                                           |
//+------------------------------------------------------------------+
ENUM_TIMEFRAMES ChartTimeframe(long seconds)
{
   if(seconds <= 15 * 60) return PERIOD_M1;
   ENUM_TIMEFRAMES list[] = {PERIOD_M5, PERIOD_M15, PERIOD_M30, PERIOD_H1, PERIOD_H4, PERIOD_D1};
   for(int i = 0; i < ArraySize(list); i++)
      if(seconds / PeriodSeconds(list[i]) <= MAX_TRADE_BARS) return list[i];
   return PERIOD_D1;
}

// How long to keep watching after the exit: a day, or as long as the trade itself, up to 5 days.
int AfterBars(ENUM_TIMEFRAMES tf, long seconds)
{
   long window = MathMin(MathMax(seconds, 86400), 5 * 86400);
   int bars = (int)(window / PeriodSeconds(tf));
   return MathMax(1, MathMin(bars, MAX_AFTER_BARS));
}

// Best and worst price while the trade was open. The first and last minute are left out of the
// candles because they also contain prices from outside the trade; entry and exit cover those.
// False when MT5 has not downloaded those candles yet.
bool Extremes(const ClosedDeal &d, double &best, double &worst)
{
   best  = d.isLong ? MathMax(d.entry, d.exit) : MathMin(d.entry, d.exit);
   worst = d.isLong ? MathMin(d.entry, d.exit) : MathMax(d.entry, d.exit);
   ENUM_TIMEFRAMES tf = (d.closeTime - d.openTime) > 5 * 86400 ? PERIOD_M15 : PERIOD_M1;
   int step = PeriodSeconds(tf);
   datetime from = (datetime)(((long)d.openTime / step + 1) * step);
   datetime to   = (datetime)(((long)d.closeTime / step - 1) * step);
   if(to < from) return true;
   MqlRates r[];
   int n = CopyRates(d.symbol, tf, from, to, r);
   if(n <= 0) return false;
   double point = SymbolInfoDouble(d.symbol, SYMBOL_POINT);
   for(int i = 0; i < n; i++)
   {
      // Candles are bid prices; a short closes at the ask.
      double add = d.isLong ? 0.0 : r[i].spread * point;
      if(d.isLong) { best = MathMax(best, r[i].high);      worst = MathMin(worst, r[i].low); }
      else         { best = MathMin(best, r[i].low + add); worst = MathMax(worst, r[i].high + add); }
   }
   return true;
}

// 1 = built, 0 = price history still downloading (try later), -1 = not finished yet
int ChartJson(const ClosedDeal &d, bool onlyIfComplete, int tries, string &json)
{
   long seconds = (long)d.closeTime - (long)d.openTime;
   ENUM_TIMEFRAMES tf = ChartTimeframe(seconds);
   int after = AfterBars(tf, seconds);

   ResetLastError();
   int entryShift = iBarShift(d.symbol, tf, d.openTime);
   int exitShift  = iBarShift(d.symbol, tf, d.closeTime);
   if(entryShift < 0 || exitShift < 0 || entryShift < exitShift) return 0;
   // Is the history really here, or is the nearest bar days away from the trade?
   datetime at = iTime(d.symbol, tf, entryShift);
   if(at == 0 || MathAbs((double)((long)d.openTime - (long)at)) > 4 * 86400 + PeriodSeconds(tf)) return 0;
   // The newest bar we have is older than the exit: still catching up.
   if(exitShift == 0 && (long)d.closeTime - (long)iTime(d.symbol, tf, 0) >= PeriodSeconds(tf) && tries < 10) return 0;

   // Bar 0 is still forming, so it can't count as finished.
   bool complete = exitShift - 1 >= after;
   if(onlyIfComplete && !complete) return -1;

   int start = MathMax(0, exitShift - after);
   int count = entryShift - start + 1 + BARS_BEFORE;
   MqlRates r[];
   int n = CopyRates(d.symbol, tf, start, count, r);
   if(n <= 0) return 0;

   double best, worst;
   bool measured = Extremes(d, best, worst);
   if(!measured && tries < 10) return 0; // after that, send the chart without the two measurements
   int dg = DigitsOf(d.symbol);
   string bars = "";
   for(int i = 0; i < n; i++)
   {
      if(i > 0) bars += ",";
      bars += "[" + (string)ToUtc(r[i].time) + "," + Price(r[i].open, dg) + "," + Price(r[i].high, dg) + "," +
              Price(r[i].low, dg) + "," + Price(r[i].close, dg) + "]";
   }
   json = "{\"ticket\":" + (string)d.ticket + ",\"positionId\":" + (string)d.positionId +
          ",\"tf\":" + (string)(PeriodSeconds(tf) / 60) + ",\"digits\":" + (string)dg +
          (measured ? ",\"best\":" + Price(best, dg) + ",\"worst\":" + Price(worst, dg) : "") +
          ",\"complete\":" + (complete ? "true" : "false") + ",\"bars\":[" + bars + "]}";
   return 1;
}

//+------------------------------------------------------------------+
//| Talking to TradeEdge                                             |
//+------------------------------------------------------------------+
string BodyStart()
{
   string body = "{\"login\":" + (string)AccountInfoInteger(ACCOUNT_LOGIN) + ",";
   if(!UsingToken())
   {
      body += "\"userId\":\"" + JsonText(UserId) + "\",";
      body += "\"accountId\":\"" + JsonText(AccountId) + "\",";
   }
   return body;
}

// Returns the HTTP status, or -1 when the request never left MT5.
int Post(string body, string &resp)
{
   char post[]; char result[];
   int len = StringToCharArray(body, post, 0, WHOLE_ARRAY, CP_UTF8);
   if(len > 0) ArrayResize(post, len - 1); // drop the trailing zero
   string headers = "Content-Type: application/json\r\nx-sync-key: " + SyncKey() + "\r\n";
   string resultHeaders;
   resp = "";
   ResetLastError();
   int status = WebRequest("POST", WebhookURL, headers, 15000, post, result, resultHeaders);
   if(status == -1)
   {
      Print("TradeEdgeSync: could not reach TradeEdge (error ", GetLastError(),
            "). Check your internet, and that your site is listed under Tools → Options → Expert Advisors → Allow WebRequest.");
      return -1;
   }
   resp = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return status;
}

bool Ok(int status) { return status >= 200 && status < 300; }

// Reads "name":[1,2,3] out of the reply and queues those tickets for a chart.
void QueueCharts(const string resp, string name, bool onlyIfComplete)
{
   if(!SendCharts) return;
   int at = StringFind(resp, "\"" + name + "\":[");
   if(at < 0) return;
   int from = at + StringLen(name) + 4;
   int to = StringFind(resp, "]", from);
   if(to <= from) return;
   string parts[];
   int n = StringSplit(StringSubstr(resp, from, to - from), ',', parts);
   for(int i = 0; i < n; i++)
   {
      ulong ticket = (ulong)StringToInteger(parts[i]);
      if(ticket > 0) AddJob(gCharts, ticket, onlyIfComplete, 0);
   }
}

void ReadChartReply(const string resp)
{
   QueueCharts(resp, "needCharts", false);
   QueueCharts(resp, "openCharts", true);
}

void SendHeartbeat()
{
   if(!UsingToken()) return;
   string resp;
   string body = BodyStart() + "\"heartbeat\":true,\"server\":\"" + JsonText(AccountInfoString(ACCOUNT_SERVER)) +
                 "\",\"balance\":" + DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2) + "}";
   int status = Post(body, resp);
   if(status != -1 && !Ok(status)) Print("TradeEdgeSync: heartbeat → HTTP ", status, " ", resp);
}

// Up to 50 waiting deals per pass. A failed send stays in the queue and is tried again.
void SendWaitingDeals()
{
   string batch = ""; int count = 0;
   ulong sent[];
   datetime now = TimeLocal();
   for(int i = 0; i < ArraySize(gDeals) && count < 50; i++)
   {
      if(gDeals[i].next > now) continue;
      ClosedDeal d;
      if(!ReadDeal(gDeals[i].ticket, d))
      {
         // Not in history yet: give it a few passes, then let it go.
         if(++gDeals[i].tries > 12) { DropJob(gDeals, i); i--; }
         continue;
      }
      if(count > 0) batch += ",";
      batch += DealJson(d);
      ArrayResize(sent, count + 1, 50);
      sent[count++] = d.ticket;
   }
   if(count == 0) return;

   string resp;
   int status = Post(BodyStart() + "\"deals\":[" + batch + "]}", resp);
   bool ok = Ok(status);
   if(status != -1) Print("TradeEdgeSync: sent ", count, " deal(s) → HTTP ", status, " ", StringSubstr(resp, 0, 300));
   // No connection or a server hiccup: soon. Refused (bad key, wrong login): slowly.
   int wait = (status == -1 || status >= 500) ? 60 : 600;
   for(int s = 0; s < count; s++)
      for(int i = 0; i < ArraySize(gDeals); i++)
         if(gDeals[i].ticket == sent[s])
         {
            if(ok) DropJob(gDeals, i); else gDeals[i].next = now + wait;
            break;
         }
   if(ok) ReadChartReply(resp);
}

// One chart per pass, so MT5 stays responsive.
void SendWaitingChart()
{
   datetime now = TimeLocal();
   for(int i = 0; i < ArraySize(gCharts); i++)
   {
      if(gCharts[i].next > now) continue;
      ClosedDeal d; string json;
      int built = ReadDeal(gCharts[i].ticket, d) ? ChartJson(d, gCharts[i].onlyIfComplete, gCharts[i].tries, json) : 0;
      if(built == -1) { DropJob(gCharts, i); i--; continue; } // the next check asks again
      if(built == 0)
      {
         // MT5 is still downloading this symbol's history.
         if(d.symbol != "") SymbolSelect(d.symbol, true);
         if(++gCharts[i].tries > MAX_CHART_TRIES)
         {
            Print("TradeEdgeSync: no price history for deal ", gCharts[i].ticket, ", chart skipped.");
            DropJob(gCharts, i);
         }
         else gCharts[i].next = now + 15;
         return;
      }
      string resp;
      int status = Post(BodyStart() + "\"chart\":" + json + "}", resp);
      if(Ok(status)) DropJob(gCharts, i);
      else
      {
         Print("TradeEdgeSync: chart → HTTP ", status, " ", StringSubstr(resp, 0, 300));
         if(status >= 400 && status < 500) DropJob(gCharts, i);
         else if(++gCharts[i].tries > MAX_CHART_TRIES) DropJob(gCharts, i);
         else gCharts[i].next = now + 60;
      }
      return;
   }
}

int CollectClosed(int days, ulong &tickets[])
{
   ArrayResize(tickets, 0);
   if(!HistorySelect(TimeTradeServer() - days * 86400, TimeTradeServer() + 86400)) return 0;
   int total = HistoryDealsTotal(), n = 0;
   for(int i = 0; i < total; i++)
   {
      ulong t = HistoryDealGetTicket(i);
      long e = HistoryDealGetInteger(t, DEAL_ENTRY);
      if(e != DEAL_ENTRY_OUT && e != DEAL_ENTRY_OUT_BY) continue;
      ArrayResize(tickets, n + 1, 256);
      tickets[n++] = t;
   }
   return n;
}

// Asks which recent charts still need candles. Only asks: it never logs a trade,
// so one you deleted from your journal stays deleted.
void CheckCharts()
{
   if(!SendCharts) return;
   ulong tickets[];
   int n = CollectClosed(CHECK_DAYS, tickets);
   if(n == 0) return;
   string list = "";
   for(int i = MathMax(0, n - 200); i < n; i++)
   {
      if(!HistoryDealSelect(tickets[i])) continue;
      list += (list == "" ? "" : ",");
      list += "{\"ticket\":" + (string)tickets[i] + ",\"positionId\":" + (string)HistoryDealGetInteger(tickets[i], DEAL_POSITION_ID) + "}";
   }
   string resp;
   if(Ok(Post(BodyStart() + "\"check\":[" + list + "]}", resp))) ReadChartReply(resp);
}

//+------------------------------------------------------------------+
int OnInit()
{
   if(!Configured())
   {
      Print("TradeEdgeSync: set LinkToken (download the EA from TradeEdge → Connect MT5), or fill SecretKey, UserId and AccountId.");
      return(INIT_SUCCEEDED);
   }
   EventSetTimer(TICK_SECONDS);
   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
void OnTimer()
{
   WatchOpenPositions();
   datetime now = TimeLocal();
   if(!TerminalInfoInteger(TERMINAL_CONNECTED)) { gConnectedAt = 0; return; }
   if(gConnectedAt == 0) gConnectedAt = now;

   if(now - gLastBeat >= HEARTBEAT_SECONDS) { gLastBeat = now; SendHeartbeat(); }

   // Wait until MT5 has caught up with the broker, so trades closed while it was off are included.
   if(!gBackfilled)
   {
      if(now - gConnectedAt < 10) return;
      gBackfilled = true;
      gLastCheck = now;
      if(BackfillDays > 0)
      {
         ulong tickets[];
         int n = CollectClosed(BackfillDays, tickets);
         for(int i = 0; i < n; i++) AddJob(gDeals, tickets[i], false, 0);
         Print("TradeEdgeSync: checking ", n, " closed deal(s) from the last ", BackfillDays, " days.");
      }
   }

   SendWaitingDeals();
   SendWaitingChart();
   if(now - gLastCheck >= CHECK_SECONDS) { gLastCheck = now; CheckCharts(); }
}

void OnDeinit(const int reason) { EventKillTimer(); }

//+------------------------------------------------------------------+
void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
{
   if(!Configured()) return;
   // Catch the first stop the moment it is set, not on the next timer pass.
   if(trans.type == TRADE_TRANSACTION_POSITION || trans.type == TRADE_TRANSACTION_DEAL_ADD) WatchOpenPositions();
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD) return;
   if(!HistoryDealSelect(trans.deal)) return;
   long entryType = HistoryDealGetInteger(trans.deal, DEAL_ENTRY);
   if(entryType != DEAL_ENTRY_OUT && entryType != DEAL_ENTRY_OUT_BY) return;
   AddJob(gDeals, trans.deal, false, 2);
}
//+------------------------------------------------------------------+
