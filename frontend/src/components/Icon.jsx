const paths = {
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  chart: 'M4 20h16M7 16v-4m5 4V8m5 8V4',
  calendar: 'M4 6h16v14H4zM8 3v6m8-6v6M4 11h16m-12 4h4',
  wallet: 'M3 7h17v13H3zM3 7l13-4v4m-1 5h5v4h-5z',
  search: 'M15 15l5 5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  accounts: 'M3 8l9-5 9 5H3zm2 12h14M7 10v7m5-7v7m5-7v7',
  shield: 'M12 2l8 4v6c0 5-4 8-8 10-4-2-8-5-8-10V6l8-4zm-4 10 3 3 5-6',
  book: 'M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zm0 0v14',
  check: 'M5 12l4 4L19 6',
}

export default function Icon({ name, size = 20 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}
