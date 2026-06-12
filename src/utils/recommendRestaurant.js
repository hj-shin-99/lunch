function parseNumbers(value) {
  return value.match(/[\d,.]+/g)?.map((number) => Number(number.replace(',', ''))) ?? []
}

function getMaxPrice(priceRange) {
  const prices = parseNumbers(priceRange)
  return prices.length > 0 ? Math.max(...prices) : 0
}

function getWalkingMinutes(distance) {
  const [minutes = 0] = parseNumbers(distance)
  return minutes
}

function getDistanceMeters(distance) {
  const [distanceValue = 0] = parseNumbers(distance)

  if (!distanceValue) {
    return null
  }

  if (distance.includes('km')) {
    return distanceValue * 1000
  }

  if (distance.includes('m')) {
    return distanceValue
  }

  if (distance.includes('도보')) {
    return getWalkingMinutes(distance) * 80
  }

  return null
}

function matchesPriceFilter(restaurant, priceFilter) {
  const maxPrice = getMaxPrice(restaurant.priceRange)

  if (priceFilter === '1만원 이하') {
    return maxPrice <= 10000
  }

  if (priceFilter === '1~1.5만원') {
    return maxPrice > 10000 && maxPrice <= 15000
  }

  if (priceFilter === '1.5만원 이상') {
    return maxPrice > 15000
  }

  return true
}

function matchesDistanceFilter(restaurant, distanceFilter) {
  const distanceMeters = getDistanceMeters(restaurant.distance)

  if (distanceFilter !== '전체' && distanceMeters === null) {
    return false
  }

  if (distanceFilter === '도보 5분 이내') {
    return distanceMeters <= 400
  }

  if (distanceFilter === '도보 10분 이내') {
    return distanceMeters <= 800
  }

  return true
}

export function getRecommendationCandidates(
  restaurants,
  { category = '전체', filters = {}, excludedIds = [] } = {},
) {
  const excludedIdSet = new Set(excludedIds)

  return restaurants.filter((restaurant) => {
    const categoryMatched = category === '전체' || restaurant.category === category
    const priceMatched = matchesPriceFilter(restaurant, filters.price ?? '전체')
    const distanceMatched = matchesDistanceFilter(restaurant, filters.distance ?? '전체')
    const soloMatched = !filters.solo || restaurant.tags.includes('혼밥 가능')
    const quickMatched = !filters.quick || restaurant.tags.includes('빠른 식사')

    return (
      categoryMatched &&
      priceMatched &&
      distanceMatched &&
      soloMatched &&
      quickMatched &&
      !excludedIdSet.has(restaurant.id)
    )
  })
}

export function recommendRestaurant(
  restaurants,
  { category = '전체', filters = {}, excludedIds = [], previousId = null } = {},
) {
  const candidates = getRecommendationCandidates(restaurants, {
    category,
    filters,
    excludedIds,
  })
  const withoutPrevious = candidates.filter((restaurant) => restaurant.id !== previousId)
  const pool = withoutPrevious.length > 0 ? withoutPrevious : candidates

  if (pool.length === 0) {
    return null
  }

  return pool[Math.floor(Math.random() * pool.length)]
}
