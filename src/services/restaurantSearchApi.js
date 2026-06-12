import { restaurants as sampleRestaurants } from '../data/restaurants'
import { applyDistanceFromOrigin } from '../utils/distance'

function getFallbackRestaurants(category, areaLocation) {
  const filteredRestaurants =
    category === '전체'
      ? sampleRestaurants
      : sampleRestaurants.filter((restaurant) => restaurant.category === category)

  const restaurants = filteredRestaurants.map((restaurant) => ({
    ...restaurant,
    source: restaurant.source ?? 'mock',
  }))

  return applyDistanceFromOrigin(restaurants, areaLocation)
}

export async function fetchNearbyRestaurants({
  area,
  keyword = '점심',
  category = '전체',
} = {}) {
  const params = new URLSearchParams({ keyword, category, area })

  try {
    const response = await fetch(`/api/restaurants?${params.toString()}`)

    if (!response.ok) {
      throw new Error(`Restaurant search failed: ${response.status}`)
    }

    const data = await response.json()
    const restaurants = data.restaurants ?? []
    const areaLocation = data.areaLocation ?? { name: area, address: area }

    if (restaurants.length === 0) {
      return {
        areaLocation,
        restaurants: getFallbackRestaurants(category, areaLocation),
        status: 'empty',
        message: '검색 결과 없음',
      }
    }

    return {
      areaLocation,
      restaurants,
      status: 'success',
      message: '검색 완료',
    }
  } catch {
    const areaLocation = { name: area, address: area }

    return {
      areaLocation,
      restaurants: getFallbackRestaurants(category, areaLocation),
      status: 'fallback',
      message: 'API 실패, 샘플 데이터 사용 중',
    }
  }
}
