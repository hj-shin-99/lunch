export function toNumberOrNull(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function hasCoordinates(location) {
  return Boolean(location?.latitude && location?.longitude)
}

export function calculateDistanceMeters(from, to) {
  if (!hasCoordinates(from) || !hasCoordinates(to)) {
    return null
  }

  const earthRadiusMeters = 6371000
  const fromLatitude = (from.latitude * Math.PI) / 180
  const toLatitude = (to.latitude * Math.PI) / 180
  const latitudeDelta = ((to.latitude - from.latitude) * Math.PI) / 180
  const longitudeDelta = ((to.longitude - from.longitude) * Math.PI) / 180
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(fromLatitude) *
      Math.cos(toLatitude) *
      Math.sin(longitudeDelta / 2) ** 2

  return Math.round(
    earthRadiusMeters * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)),
  )
}

export function formatDistance(distanceMeters) {
  if (!distanceMeters) {
    return '거리 정보 없음'
  }

  if (distanceMeters >= 1000) {
    return `약 ${(distanceMeters / 1000).toFixed(1)}km`
  }

  return `약 ${distanceMeters}m`
}

export function applyDistanceFromOrigin(restaurants, originLocation) {
  return restaurants.map((restaurant) => {
    const distanceMeters = calculateDistanceMeters(originLocation, restaurant)

    return {
      ...restaurant,
      distance: formatDistance(distanceMeters),
    }
  })
}
