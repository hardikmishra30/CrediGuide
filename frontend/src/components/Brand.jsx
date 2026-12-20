import { Link } from 'react-router-dom'

export default function Brand() {
  return <Link className="brand" to="/" aria-label="CrediGuide home">
    <svg aria-hidden="true" width="34" height="34" viewBox="0 0 34 34">
      <rect width="34" height="34" rx="9" fill="#2154bc" />
      <path d="M7 21l7-10 4 6 4-6h5l-9 14-4-6-3 4z" fill="white" />
    </svg>
    CrediGuide
  </Link>
}
