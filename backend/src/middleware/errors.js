export function notFound(_request, response) {
  response.status(404).json({ error: 'Route not found' })
}

export function handleError(error, _request, response, next) {
  if (response.headersSent) return next(error)

  const status = error.status ?? 500
  if (status >= 500) console.error(error)
  response.status(status).json({
    error: status >= 500 ? 'Internal server error' : 'Invalid request',
  })
}
