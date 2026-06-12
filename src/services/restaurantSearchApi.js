import { restaurants as sampleRestaurants } from '../data/restaurants'

function getFallbackRestaurants(category) {
  const normalizedCategory = category === '카페' ? '카페/간단식' : category
  const filteredRestaurants =
    normalizedCategory === '전체'
      ? sampleRestaurants
      : sampleRestaurants.filter((restaurant) => restaurant.category === normalizedCategory)

  return filteredRestaurants.map((restaurant) => ({
    id: `sample-${restaurant.id}`,
    name: restaurant.name,
    category: category === '카페' ? '카페' : restaurant.category,
    mainMenus: restaurant.mainMenus,
    address: restaurant.address,
    latitude: restaurant.latitude,
    longitude: restaurant.longitude,
    mapUrl: restaurant.mapUrl,
    source: 'mock',
  }))
}

export async function fetchNearbyRestaurants({ area, category = '전체', keyword = '점심' }) {
  const params = new URLSearchParams({ area, category, keyword })

  try {
    const response = await fetch(`/api/restaurants?${params.toString()}`)
    const data = await response.json()
    const areaLocation = data.areaLocation ?? { name: area, address: area }

    if (!response.ok) {
      console.error('Restaurant search API failed:', data)
      return {
        areaLocation,
        restaurants: data.restaurants?.length ? data.restaurants : getFallbackRestaurants(category),
        status: 'fallback',
        message: `검색 API 실패 · 샘플 데이터 사용 중`,
        detail: data.message ? `${data.message}${data.detail ? ` (${data.detail})` : ''}` : '',
        totalCount: data.count ?? data.restaurants?.length ?? 0,
        geocodedCount: data.geocodedCount ?? 0,
      }
    }

    if (!data.restaurants?.length) {
      return {
        areaLocation,
        restaurants: getFallbackRestaurants(category),
        status: 'empty',
        message: '검색 결과 없음 · 샘플 데이터 사용 중',
        detail: '',
        totalCount: 0,
        geocodedCount: 0,
      }
    }

    return {
      areaLocation,
      restaurants: data.restaurants,
      status: 'success',
      message: `검색 완료 · ${data.restaurants.length}개 결과`,
      detail: '',
      totalCount: data.count ?? data.restaurants.length,
      geocodedCount: data.geocodedCount ?? data.restaurants.filter(
        (restaurant) => restaurant.latitude && restaurant.longitude,
      ).length,
    }
  } catch (error) {
    console.error('Restaurant search request failed:', error)
    return {
      areaLocation: { name: area, address: area },
      restaurants: getFallbackRestaurants(category),
      status: 'fallback',
      message: '검색 API 실패 · 샘플 데이터 사용 중',
      detail: error instanceof Error ? error.message : 'Unknown error',
      totalCount: 0,
      geocodedCount: 0,
    }
  }
}
