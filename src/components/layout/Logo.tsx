import { useId } from "react";

const MARK = "M48 57H216C247 57 274 74 292 97L474 330H48ZM597 110C615 78 650 57 694 57H1183L1035 329H826C803 329 786 338 776 356L469 918 286 677Z";
const TRADE = "M643.7 237.1H754.2V266.9H714.8V382.9H681.1V266.9H643.7ZM748.1 383.7V327C748.1 292 769 269.4 804 269.4C809.5 269.4 814.5 270 819 271.2V302C814 300.5 809 299.9 804 299.9C788.5 300.2 780.5 310.5 780.5 328V383.7ZM912.9 383.8H944.4L944.4 327.7A60.9 58.7 0 0 0 905.3 272.9A60.9 58.7 0 0 0 838.2 288.4A60.9 58.7 0 0 0 829.2 354.3A60.9 58.7 0 0 0 889.9 386.1L912.9 372.3ZM854.3 327.8a29.2 29.4 0 1 0 58.4 0a29.2 29.4 0 1 0 -58.4 0ZM1045.7 224.7H1078.5L1078.5 328.5A60.9 58.4 0 0 1 1039.4 383A60.9 58.4 0 0 1 972.3 367.6A60.9 58.4 0 0 1 963.3 302A60.9 58.4 0 0 1 1024 270.4L1045.7 284.5ZM988.2 328.1a29.3 29.5 0 1 0 58.6 0a29.3 29.5 0 1 0 -58.6 0ZM1210.2 337.9A60.1 58.7 0 0 0 1166.3 270.9A60.1 58.7 0 0 0 1094.3 308.1A60.1 58.7 0 0 0 1126.3 381.2A60.1 58.7 0 0 0 1203.6 356.2L1175.6 346.5A31 31 0 0 1 1146.2 358.2A31 31 0 0 1 1121.8 337.9ZM1121.5 318A31 31 0 0 1 1151 296.6A31 31 0 0 1 1180.5 318Z";
const EDGE = "M1225.7 235.7H1326.5V265.3H1259.2V293.7H1320V322.2H1259.2V353.3H1326.5V382.8H1225.7ZM1423.2 224.8H1455.8L1455.8 327.7A60.6 57.8 0 0 1 1416.7 381.8A60.6 57.8 0 0 1 1349.8 366A60.6 57.8 0 0 1 1341.6 300.8A60.6 57.8 0 0 1 1402.6 270.3L1423.2 284.5ZM1366.1999999999998 327.5a28.9 29.5 0 1 0 57.8 0a28.9 29.5 0 1 0 -57.8 0ZM1589.7 273.6H1559.4V286L1533 270A60.8 57.5 0 0 0 1476.1 298.6A60.8 57.5 0 0 0 1478.4 359.6A60.8 57.5 0 0 0 1537.3 384.3L1557.9 372L1558 379A28 30.8 0 0 1 1537.7 408.6A28 30.8 0 0 1 1506.3 395.3L1473.1 398.6A60.2 59.6 0 0 0 1540.2 436.3A60.2 59.6 0 0 0 1589.7 377.7ZM1499.8999999999999 327.6a29.2 29.3 0 1 0 58.4 0a29.2 29.3 0 1 0 -58.4 0ZM1720 337.6A59.7 58.3 0 0 0 1676.4 271.1A59.7 58.3 0 0 0 1604.9 308A59.7 58.3 0 0 0 1636.7 380.7A59.7 58.3 0 0 0 1713.4 355.8L1685.8 346.3A31 31 0 0 1 1656.4 358A31 31 0 0 1 1632 337.7ZM1631.7 317.8A31 31 0 0 1 1661.2 296.4A31 31 0 0 1 1690.7 317.8Z";

function Gradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="-218" y1="218" x2="554" y2="-554">
      <stop offset="0.042" stopColor="#08e18f" />
      <stop offset="0.208" stopColor="#1ceb70" />
      <stop offset="0.375" stopColor="#38f452" />
      <stop offset="0.542" stopColor="#51f833" />
      <stop offset="0.708" stopColor="#71fa17" />
      <stop offset="0.958" stopColor="#95fa0e" />
    </linearGradient>
  );
}

/** The mark on its own. */
export function LogoMark({ className = "" }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="40 49 1151 877" className={className} aria-hidden="true">
      <defs><Gradient id={id} /></defs>
      <path fill={`url(#${id})`} d={MARK} />
    </svg>
  );
}

/** The mark with the name. "Trade" takes the text colour; made for dark green and black. */
export function Logo({ className = "" }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="321 223 1401 216" className={className} role="img" aria-label="TradeEdge">
      <defs><Gradient id={id} /></defs>
      <path transform="translate(310 210) scale(.25)" fill={`url(#${id})`} d={MARK} />
      <path fill="currentColor" fillRule="evenodd" d={TRADE} />
      <path fill="#6ffa05" fillRule="evenodd" d={EDGE} />
    </svg>
  );
}
