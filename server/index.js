import cors from 'cors'
import dotenv from 'dotenv'
import express from 'express'

dotenv.config()

const app = express()
const PORT = 4000
const NAVER_LOCAL_SEARCH_URL = 'https://openapi.naver.com/v1/search/local.json'
const NAVER_GEOCODING_URL = 'https://naveropenapi.apigw.ntruss.com/map-geocode/v2/geocode'
const DEFAULT_KEYWORD = '점심'
const CATEGORY_SEARCH_TERMS = {
  전체: '맛집',
  한식: '한식',
  중식: '중식',
  일식: '일식',
  양식: '양식',
  분식: '분식',
  고기: '고기',
  '국밥/찌개': '국밥 찌개',
  '면/덮밥': '면 덮밥',
  '카페/간단식': '카페 샌드위치',
}

app.use(cors())
app.use(express.json())

function stripHtml(value = '') {
  return value.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&').trim()
}

function getSearchHeaders() {
  return {
    'X-Naver-Client-Id': process.env.NAVER_SEARCH_CLIENT_ID,
    'X-Naver-Client-Secret': process.env.NAVER_SEARCH_CLIENT_SECRET,
  }
}

function getGeocodingHeaders() {
  return {
    'x-ncp-apigw-api-key-id': process.env.VITE_NAVER_MAP_CLIENT_ID,
    'x-ncp-apigw-api-key': process.env.NAVER_SEARCH_CLIENT_SECRET,
  }
}

function hasRequiredNaverKeys() {
  return Boolean(
    process.env.NAVER_SEARCH_CLIENT_ID &&
      process.env.NAVER_SEARCH_CLIENT_SECRET &&
      process.env.VITE_NAVER_MAP_CLIENT_ID,
  )
}

function createSearchQuery({ keyword, category, area }) {
  const categoryKeyword = CATEGORY_SEARCH_TERMS[category] ?? CATEGORY_SEARCH_TERMS.전체
  return `${area} ${categoryKeyword || keyword || DEFAULT_KEYWORD}`.trim()
}

function calculateDistanceMeters(from, to) {
  if (!from.latitude || !from.longitude || !to.latitude || !to.longitude) {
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

function formatDistance(distanceMeters) {
  if (!distanceMeters) {
    return '거리 정보 없음'
  }

  if (distanceMeters >= 1000) {
    return `약 ${(distanceMeters / 1000).toFixed(1)}km`
  }

  return `약 ${distanceMeters}m`
}

async function searchRestaurants({ keyword, category, area }) {
  const url = new URL(NAVER_LOCAL_SEARCH_URL)
  url.searchParams.set('query', createSearchQuery({ keyword, category, area }))
  url.searchParams.set('display', '10')
  url.searchParams.set('start', '1')
  url.searchParams.set('sort', 'random')

  const response = await fetch(url, {
    headers: getSearchHeaders(),
  })

  if (!response.ok) {
    throw new Error(`Naver local search failed: ${response.status}`)
  }

  const data = await response.json()
  return data.items ?? []
}

async function geocodeAddress(address) {
  if (!address) {
    return { latitude: null, longitude: null }
  }

  const url = new URL(NAVER_GEOCODING_URL)
  url.searchParams.set('query', address)

  const response = await fetch(url, {
    headers: getGeocodingHeaders(),
  })

  if (!response.ok) {
    throw new Error(`Naver geocoding failed: ${response.status}`)
  }

  const data = await response.json()
  const [firstAddress] = data.addresses ?? []

  return {
    latitude: firstAddress ? Number(firstAddress.y) : null,
    longitude: firstAddress ? Number(firstAddress.x) : null,
  }
}

function inferMainMenus(item, fallbackCategory) {
  const categoryParts = stripHtml(item.category).split('>').filter(Boolean)
  const lastCategory = categoryParts.at(-1)
  return [lastCategory || fallbackCategory || '점심 메뉴']
}

async function normalizeRestaurant(item, index, category, areaLocation) {
  const name = stripHtml(item.title)
  const address = item.roadAddress || item.address || ''
  const coordinates = await geocodeAddress(address)
  const distanceMeters = calculateDistanceMeters(areaLocation, coordinates)

  return {
    id: `naver-${index + 1}-${Date.now()}`,
    name,
    category: category && category !== '전체' ? category : '전체',
    mainMenus: inferMainMenus(item, category),
    priceRange: '가격 정보 확인 필요',
    distance: formatDistance(distanceMeters),
    address,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    openStatus: '영업 정보 확인 필요',
    tags: ['네이버 검색', '위치 확인 필요'],
    rating: 0,
    mapUrl: item.link || '',
    description: `${name} 네이버 지역 검색 결과입니다.`,
    source: 'naver',
  }
}

app.get('/api/restaurants', async (request, response) => {
  const { area = '', keyword = DEFAULT_KEYWORD, category = '전체' } = request.query
  const trimmedArea = String(area).trim()

  if (!trimmedArea) {
    response.status(400).json({
      message: 'Area is required.',
      restaurants: [],
      source: 'fallback-required',
    })
    return
  }

  if (!hasRequiredNaverKeys()) {
    response.status(503).json({
      message: 'Naver API keys are not configured on the server.',
      restaurants: [],
      source: 'fallback-required',
    })
    return
  }

  try {
    const areaCoordinates = await geocodeAddress(trimmedArea).catch(() => ({
      latitude: null,
      longitude: null,
    }))
    const areaLocation = {
      name: trimmedArea,
      address: trimmedArea,
      ...areaCoordinates,
    }
    const items = await searchRestaurants({ keyword, category, area: trimmedArea })
    const restaurants = await Promise.all(
      items.map((item, index) => normalizeRestaurant(item, index, category, areaLocation)),
    )

    response.json({
      restaurants,
      areaLocation,
      source: 'naver',
      count: restaurants.length,
    })
  } catch (error) {
    response.status(502).json({
      message: error instanceof Error ? error.message : 'Naver API request failed.',
      restaurants: [],
      source: 'fallback-required',
    })
  }
})

app.listen(PORT, () => {
  console.log(`Lunch API server listening on http://localhost:${PORT}`)
})
