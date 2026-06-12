import cors from 'cors'
import dotenv from 'dotenv'
import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { restaurants as sampleRestaurants } from '../src/data/restaurants.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '..', '.env') })

const app = express()
const PORT = 4000
const NAVER_LOCAL_SEARCH_URL = 'https://openapi.naver.com/v1/search/local.json'
const NAVER_GEOCODING_URL = 'https://maps.apigw.ntruss.com/map-geocode/v2/geocode'
const DISPLAY_COUNT = 30
const CATEGORY_TERMS = {
  전체: '',
  한식: '한식',
  중식: '중식',
  일식: '일식',
  양식: '양식',
  분식: '분식',
  카페: '카페',
}

app.use(cors())
app.use(express.json())

class ApiError extends Error {
  constructor(errorType, message, detail, status = 500) {
    super(message)
    this.errorType = errorType
    this.detail = detail
    this.status = status
  }
}

function logEnvironmentStatus() {
  console.log(`NAVER_SEARCH_CLIENT_ID exists: ${Boolean(process.env.NAVER_SEARCH_CLIENT_ID)}`)
  console.log(
    `NAVER_SEARCH_CLIENT_SECRET exists: ${Boolean(process.env.NAVER_SEARCH_CLIENT_SECRET)}`,
  )
  console.log(`NAVER_MAP_CLIENT_ID exists: ${Boolean(process.env.NAVER_MAP_CLIENT_ID)}`)
  console.log(`NAVER_MAP_CLIENT_SECRET exists: ${Boolean(process.env.NAVER_MAP_CLIENT_SECRET)}`)
  console.log(`VITE_NAVER_MAP_CLIENT_ID exists: ${Boolean(process.env.VITE_NAVER_MAP_CLIENT_ID)}`)
}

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
    'X-NCP-APIGW-API-KEY-ID': process.env.NAVER_MAP_CLIENT_ID,
    'X-NCP-APIGW-API-KEY': process.env.NAVER_MAP_CLIENT_SECRET,
  }
}

function hasSearchKeys() {
  return Boolean(process.env.NAVER_SEARCH_CLIENT_ID && process.env.NAVER_SEARCH_CLIENT_SECRET)
}

function hasGeocodingKeys() {
  return Boolean(process.env.NAVER_MAP_CLIENT_ID && process.env.NAVER_MAP_CLIENT_SECRET)
}

function getSearchQueries(area, category) {
  const term = CATEGORY_TERMS[category] ?? ''
  const areaTerms = getAreaSearchTerms(area)
  const queries = []

  areaTerms.forEach((areaTerm) => {
    if (!term) {
      queries.push(`${areaTerm} 맛집`, `${areaTerm} 음식점`, `${areaTerm} 점심`)
      return
    }

    if (category === '카페') {
      queries.push(`${areaTerm} 카페`, `${areaTerm} 카페 맛집`, `${areaTerm} 점심`, `${areaTerm} 맛집`)
      return
    }

    queries.push(
      `${areaTerm} ${term} 맛집`,
      `${areaTerm} ${term} 음식점`,
      `${areaTerm} 점심`,
      `${areaTerm} 맛집`,
    )
  })

  return [...new Set(queries)]
}

function getAreaSearchTerms(area) {
  const terms = []
  const station = area.match(/[가-힣A-Za-z0-9]+역/)?.[0]
  const road = area.match(/[가-힣A-Za-z0-9]+(?:대로|로|길)/)?.[0]
  const district = area.match(/[가-힣]+구/)?.[0]
  const neighborhood = area.match(/[가-힣]+동/)?.[0]
  const roadTerm = road?.replace(/\d+길$/, '').replace(/\d+$/, '')

  if (station) {
    terms.push(station)
  }

  if (roadTerm?.includes('대로')) {
    terms.push(roadTerm)
  }

  if (district) {
    terms.push(district)
  }

  if (neighborhood) {
    terms.push(neighborhood)
  }

  if (roadTerm && !roadTerm.includes('대로')) {
    terms.push(roadTerm)
  }

  terms.push(area)

  return [...new Set(terms.filter(Boolean))]
}

function getCoordinatesFromSearchItem(item) {
  const longitude = Number(item.mapx) / 10000000
  const latitude = Number(item.mapy) / 10000000

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { latitude: null, longitude: null }
  }

  return { latitude, longitude }
}

function getFallbackRestaurants(category) {
  const normalizedCategory = category === '카페' ? '카페/간단식' : category
  const restaurants = normalizedCategory === '전체'
    ? sampleRestaurants
    : sampleRestaurants.filter((restaurant) => restaurant.category === normalizedCategory)

  return restaurants.slice(0, DISPLAY_COUNT).map((restaurant) => ({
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

function createFailureResponse({ error, category, areaLocation }) {
  const restaurants = getFallbackRestaurants(category)

  return {
    success: false,
    errorType: error.errorType,
    message: error.message,
    detail: error.detail,
    fallback: true,
    restaurants,
    areaLocation,
    count: restaurants.length,
    geocodedCount: restaurants.filter((restaurant) => restaurant.latitude && restaurant.longitude).length,
  }
}

async function callNaverSearch(query) {
  const url = `${NAVER_LOCAL_SEARCH_URL}?query=${encodeURIComponent(
    query,
  )}&display=${DISPLAY_COUNT}&start=1&sort=random`
  const response = await fetch(url, { headers: getSearchHeaders() })

  if (!response.ok) {
    const detail = await response.text()
    const isAuthError = response.status === 401 || response.status === 403
    throw new ApiError(
      isAuthError ? 'NAVER_AUTH_ERROR' : 'NAVER_SEARCH_ERROR',
      isAuthError ? '네이버 인증 실패' : '네이버 검색 API 실패',
      `status ${response.status} ${response.statusText} ${detail}`.trim(),
      response.status,
    )
  }

  const data = await response.json()
  return data.items ?? []
}

async function searchRestaurants(area, category) {
  const uniqueRestaurants = new Map()

  for (const query of getSearchQueries(area, category)) {
    const items = await callNaverSearch(query)

    items.forEach((item) => {
      const name = stripHtml(item.title)
      if (!name || uniqueRestaurants.has(name)) {
        return
      }
      uniqueRestaurants.set(name, item)
    })

    if (uniqueRestaurants.size >= DISPLAY_COUNT) {
      break
    }
  }

  return [...uniqueRestaurants.values()].slice(0, DISPLAY_COUNT)
}

async function geocode(query) {
  if (!query) {
    return { latitude: null, longitude: null }
  }

  if (!hasGeocodingKeys()) {
    throw new ApiError(
      'NAVER_GEOCODING_CONFIG_ERROR',
      '네이버 Geocoding 환경변수가 부족합니다.',
      'NAVER_MAP_CLIENT_ID and NAVER_MAP_CLIENT_SECRET are required.',
      503,
    )
  }

  const url = `${NAVER_GEOCODING_URL}?query=${encodeURIComponent(query)}`
  const response = await fetch(url, { headers: getGeocodingHeaders() })

  if (!response.ok) {
    const detail = await response.text()
    throw new ApiError(
      'NAVER_GEOCODING_ERROR',
      '네이버 Geocoding 실패',
      `status ${response.status} ${response.statusText} ${detail}`.trim(),
      response.status,
    )
  }

  const data = await response.json()
  const [address] = data.addresses ?? []

  return {
    latitude: address ? Number(address.y) : null,
    longitude: address ? Number(address.x) : null,
  }
}

async function resolveLocation(query) {
  try {
    const coordinates = await geocode(query)
    return {
      query,
      address: query,
      ...coordinates,
      source: 'geocoding',
    }
  } catch (error) {
    console.error('Geocoding API failed:', error)
  }

  try {
    const [item] = await callNaverSearch(query)
    const coordinates = item ? getCoordinatesFromSearchItem(item) : { latitude: null, longitude: null }

    if (coordinates.latitude && coordinates.longitude) {
      return {
        query,
        address: item.roadAddress || item.address || stripHtml(item.title),
        ...coordinates,
        source: 'local-search-coordinate',
      }
    }
  } catch (error) {
    console.error('Local search coordinate fallback failed:', error)
  }

  return {
    query,
    address: query,
    latitude: null,
    longitude: null,
    source: 'none',
  }
}

function inferMenu(item, category) {
  const categoryParts = stripHtml(item.category).split('>').filter(Boolean)
  return [categoryParts.at(-1) || CATEGORY_TERMS[category] || '맛집']
}

async function normalizeRestaurant(item, index, category) {
  const name = stripHtml(item.title)
  const address = item.roadAddress || item.address || ''
  const geocoded = await geocode(address).catch((error) => {
    console.error(`Restaurant geocoding failed: ${address}`, error)
    return getCoordinatesFromSearchItem(item)
  })
  const searchCoordinates = getCoordinatesFromSearchItem(item)
  const latitude = geocoded.latitude ?? searchCoordinates.latitude
  const longitude = geocoded.longitude ?? searchCoordinates.longitude

  return {
    id: `naver-${index + 1}-${name}`,
    name,
    category: category === '전체' ? stripHtml(item.category).split('>').at(-1) || '맛집' : category,
    mainMenus: inferMenu(item, category),
    address,
    latitude,
    longitude,
    mapUrl: item.link || `https://search.naver.com/search.naver?query=${encodeURIComponent(name)}`,
    source: 'naver',
  }
}

app.get('/api/restaurants', async (request, response) => {
  const area = String(request.query.area ?? '').trim()
  const category = String(request.query.category ?? '전체').trim() || '전체'

  if (!area) {
    const areaLocation = { name: '', address: '', latitude: null, longitude: null }
    response.status(400).json(
      createFailureResponse({
        error: new ApiError('VALIDATION_ERROR', '지역명 또는 주소가 필요합니다.', 'area is empty', 400),
        category,
        areaLocation,
      }),
    )
    return
  }

  const resolvedArea = await resolveLocation(area)
  const areaLocation = {
    name: area,
    address: resolvedArea.address,
    latitude: resolvedArea.latitude,
    longitude: resolvedArea.longitude,
    source: resolvedArea.source,
  }

  if (!hasSearchKeys()) {
    response.status(503).json(
      createFailureResponse({
        error: new ApiError(
          'NAVER_CONFIG_ERROR',
          '네이버 검색 API 환경변수가 부족합니다.',
          'NAVER_SEARCH_CLIENT_ID and NAVER_SEARCH_CLIENT_SECRET are required.',
          503,
        ),
        category,
        areaLocation,
      }),
    )
    return
  }

  try {
    const items = await searchRestaurants(area, category)
    const restaurants = await Promise.all(
      items.map((item, index) => normalizeRestaurant(item, index, category)),
    )
    const geocodedCount = restaurants.filter(
      (restaurant) => restaurant.latitude && restaurant.longitude,
    ).length

    response.json({
      success: true,
      restaurants,
      areaLocation,
      count: restaurants.length,
      geocodedCount,
      fallback: false,
    })
  } catch (error) {
    console.error('Restaurants API failed:', error)
    const apiError = error instanceof ApiError
      ? error
      : new ApiError(
          'NAVER_SEARCH_ERROR',
          '네이버 검색 API 실패',
          error instanceof Error ? error.message : 'Unknown error',
          502,
        )

    response.status(apiError.status).json(
      createFailureResponse({ error: apiError, category, areaLocation }),
    )
  }
})

app.get('/api/geocode', async (request, response) => {
  const query = String(request.query.query ?? '').trim()

  if (!query) {
    response.status(400).json({
      success: false,
      errorType: 'VALIDATION_ERROR',
      message: 'query 파라미터가 필요합니다.',
    })
    return
  }

  try {
    const location = await resolveLocation(query)

    if (!location.latitude || !location.longitude) {
      response.status(404).json({
        success: false,
        errorType: 'GEOCODING_NOT_FOUND',
        message: '주소를 찾지 못했습니다.',
        detail: '역명, 도로명 주소, 건물명+지역명으로 다시 검색해주세요.',
        location,
      })
      return
    }

    response.json({ success: true, query, location })
  } catch (error) {
    console.error('Geocode endpoint failed:', error)
    response.status(error instanceof ApiError ? error.status : 502).json({
      success: false,
      errorType: error instanceof ApiError ? error.errorType : 'NAVER_GEOCODING_ERROR',
      message: error instanceof Error ? error.message : '네이버 Geocoding 실패',
      detail: error instanceof ApiError ? error.detail : 'Unknown error',
    })
  }
})

app.get('/api/test-naver', async (request, response) => {
  const query = String(request.query.query ?? '').trim()

  if (!query) {
    response.status(400).json({
      success: false,
      errorType: 'VALIDATION_ERROR',
      message: 'query 파라미터가 필요합니다.',
      detail: 'Use /api/test-naver?query=신사역%20맛집',
    })
    return
  }

  try {
    response.json({ success: true, query, result: { items: await callNaverSearch(query) } })
  } catch (error) {
    console.error('Test Naver API failed:', error)
    response.status(error instanceof ApiError ? error.status : 502).json({
      success: false,
      errorType: error instanceof ApiError ? error.errorType : 'NAVER_SEARCH_ERROR',
      message: error instanceof Error ? error.message : '네이버 검색 API 실패',
      detail: error instanceof ApiError ? error.detail : 'Unknown error',
    })
  }
})

app.listen(PORT, () => {
  logEnvironmentStatus()
  console.log(`Lunch API server listening on http://localhost:${PORT}`)
})
