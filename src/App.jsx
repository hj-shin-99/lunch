import { useEffect, useRef, useState } from 'react'
import './App.css'
import { categories } from './data/restaurants'
import {
  createMarker,
  fitMapToLocations,
  hasNaverMapClientId,
  initializeMap,
  loadNaverMapScript,
} from './services/naverMap'
import { fetchNearbyRestaurants } from './services/restaurantSearchApi'
import { calculateDistanceMeters, formatDistance, hasCoordinates } from './utils/distance'

const STORAGE_KEYS = {
  currentArea: 'lunch-current-area',
  recentAreas: 'lunch-recent-areas',
}
const naverMapClientId = import.meta.env.VITE_NAVER_MAP_CLIENT_ID
const DAUM_POSTCODE_SCRIPT_ID = 'daum-postcode-script'
const radiusOptions = [
  { label: '300m', value: '300' },
  { label: '500m', value: '500' },
  { label: '1km', value: '1000' },
  { label: '2km', value: '2000' },
  { label: '제한 없음', value: 'none' },
]

function loadStorage(key, fallback) {
  try {
    const savedValue = localStorage.getItem(key)
    return savedValue ? JSON.parse(savedValue) : fallback
  } catch {
    return fallback
  }
}

function saveStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value))
}

function addRecentArea(areas, area) {
  return [area, ...areas.filter((recentArea) => recentArea !== area)].slice(0, 3)
}

function pickRandomRestaurant(restaurants, previousId) {
  const candidates = restaurants.filter((restaurant) => restaurant.id !== previousId)
  const pool = candidates.length > 0 ? candidates : restaurants

  if (pool.length === 0) {
    return null
  }

  return pool[Math.floor(Math.random() * pool.length)]
}

function filterRestaurantsByRadius(restaurants, originLocation, radius) {
  return restaurants
    .map((restaurant) => {
      const distanceMeters = calculateDistanceMeters(originLocation, restaurant)

      return {
        ...restaurant,
        distanceMeters,
        distanceLabel: distanceMeters ? formatDistance(distanceMeters) : '',
      }
    })
    .filter((restaurant) => {
      if (radius === 'none') {
        return true
      }

      return restaurant.distanceMeters !== null && restaurant.distanceMeters <= Number(radius)
    })
}

function getRadiusLabel(radius) {
  return radiusOptions.find((option) => option.value === radius)?.label ?? '500m'
}

function getMapMessage(mapStatus) {
  if (mapStatus === 'missing-key') {
    return '지도 API 키를 설정하면 지도를 볼 수 있습니다.'
  }

  if (mapStatus === 'failed') {
    return '네이버 지도를 불러오지 못했습니다.'
  }

  if (mapStatus === 'no-coordinates') {
    return '주소 검색 후 지도를 표시합니다.'
  }

  if (mapStatus === 'loading') {
    return '지도를 불러오는 중입니다.'
  }

  return '주소 검색 후 지도를 표시합니다.'
}

async function fetchGeocode(query) {
  const response = await fetch(`/api/geocode?query=${encodeURIComponent(query)}`)
  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.message || '주소 검색 실패')
  }

  return data.location
}

function loadDaumPostcodeScript() {
  if (window.daum?.Postcode) {
    return Promise.resolve(window.daum.Postcode)
  }

  const existingScript = document.getElementById(DAUM_POSTCODE_SCRIPT_ID)

  if (existingScript) {
    return new Promise((resolve, reject) => {
      existingScript.addEventListener('load', () => resolve(window.daum?.Postcode), {
        once: true,
      })
      existingScript.addEventListener('error', reject, { once: true })
    })
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.id = DAUM_POSTCODE_SCRIPT_ID
    script.src = 'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js'
    script.async = true
    script.onload = () => resolve(window.daum?.Postcode)
    script.onerror = reject
    document.head.append(script)
  })
}

function App() {
  const mapContainerRef = useRef(null)
  const markerRefs = useRef([])
  const [areaInput, setAreaInput] = useState(() => loadStorage(STORAGE_KEYS.currentArea, ''))
  const [currentArea, setCurrentArea] = useState(() => loadStorage(STORAGE_KEYS.currentArea, ''))
  const [recentAreas, setRecentAreas] = useState(() => loadStorage(STORAGE_KEYS.recentAreas, []))
  const [activeCategory, setActiveCategory] = useState('전체')
  const [allRestaurants, setAllRestaurants] = useState([])
  const [restaurants, setRestaurants] = useState([])
  const [recommendation, setRecommendation] = useState(null)
  const [areaLocation, setAreaLocation] = useState(null)
  const [confirmedLocation, setConfirmedLocation] = useState(null)
  const [addressStatus, setAddressStatus] = useState('')
  const [radius, setRadius] = useState('none')
  const [previousId, setPreviousId] = useState(null)
  const [apiStatus, setApiStatus] = useState('지역 검색 전')
  const [apiDetail, setApiDetail] = useState('')
  const [searchCounts, setSearchCounts] = useState({ total: 0, geocoded: 0, candidates: 0 })
  const [mapLoadStatus, setMapLoadStatus] = useState('idle')
  const [mapDetail, setMapDetail] = useState('')
  const isSearching = apiStatus === '검색 중'
  const canRecommend = currentArea && restaurants.length > 0 && !isSearching
  const hasMapKey = hasNaverMapClientId(naverMapClientId)
  const hasAreaCoordinates = hasCoordinates(areaLocation)
  const hasRestaurantCoordinates = hasCoordinates(recommendation)
  const mapStatus = !currentArea
    ? 'idle'
    : !hasMapKey
      ? 'missing-key'
      : !hasAreaCoordinates && !hasRestaurantCoordinates
        ? 'no-coordinates'
        : mapLoadStatus

  function recommendFromList(nextRestaurants = restaurants) {
    const nextRecommendation = pickRandomRestaurant(nextRestaurants, previousId)

    setRecommendation(nextRecommendation)
    setPreviousId(nextRecommendation?.id ?? null)
  }

  function applyRadiusAndRecommend(nextRestaurants, originLocation, nextRadius = radius) {
    const nextCandidates = filterRestaurantsByRadius(nextRestaurants, originLocation, nextRadius)

    setAllRestaurants(nextRestaurants)
    setRestaurants(nextCandidates)
    recommendFromList(nextCandidates)
    setSearchCounts((currentCounts) => ({ ...currentCounts, candidates: nextCandidates.length }))
    return nextCandidates
  }

  async function searchArea(category = activeCategory, area = currentArea) {
    const nextArea = area.trim()

    if (!nextArea) {
      setApiStatus('지역을 먼저 검색해주세요')
      setApiDetail('')
      return
    }

    const nextRecentAreas = addRecentArea(recentAreas, nextArea)
    setCurrentArea(nextArea)
    setAreaInput(nextArea)
    setRecentAreas(nextRecentAreas)
    saveStorage(STORAGE_KEYS.currentArea, nextArea)
    saveStorage(STORAGE_KEYS.recentAreas, nextRecentAreas)
    setActiveCategory(category)
    setApiStatus('검색 중')
    setApiDetail('')
    setMapLoadStatus('loading')
    setMapDetail('')

    const result = await fetchNearbyRestaurants({ area: nextArea, category })
    const nextOriginLocation = confirmedLocation?.address === nextArea
      ? confirmedLocation
      : result.areaLocation
    const nextRestaurants = applyRadiusAndRecommend(result.restaurants, nextOriginLocation)

    setAreaLocation(nextOriginLocation)
    setApiStatus(result.message)
    setApiDetail(result.detail)
    setSearchCounts({
      total: result.totalCount ?? result.restaurants.length,
      geocoded: result.geocodedCount ?? result.restaurants.filter(hasCoordinates).length,
      candidates: nextRestaurants.length,
    })
  }

  function handleRadiusChange(event) {
    const nextRadius = event.target.value
    setRadius(nextRadius)

    if (allRestaurants.length === 0 || !areaLocation) {
      return
    }

    const nextRestaurants = filterRestaurantsByRadius(allRestaurants, areaLocation, nextRadius)
    setRestaurants(nextRestaurants)
    recommendFromList(nextRestaurants)
    setSearchCounts((currentCounts) => ({ ...currentCounts, candidates: nextRestaurants.length }))
  }

  async function handleAddressSearch() {
    try {
      const Postcode = await loadDaumPostcodeScript()

      if (!Postcode) {
        throw new Error('주소 검색 스크립트를 불러오지 못했습니다.')
      }

      new Postcode({
        oncomplete: async (data) => {
          const selectedAddress = data.roadAddress || data.jibunAddress || data.address
          setAreaInput(selectedAddress)
          setAddressStatus('좌표를 변환하는 중입니다.')

          try {
            const location = await fetchGeocode(selectedAddress)
            setConfirmedLocation(location)
            setAreaLocation(location)
            setCurrentArea(selectedAddress)
            setAddressStatus('')
            setMapLoadStatus('loading')
          } catch (error) {
            console.error('Address geocoding failed:', error)
            setConfirmedLocation(null)
            setAddressStatus('좌표 변환 실패')
          }
        },
      }).open()
    } catch (error) {
      console.error('Address search failed:', error)
      setConfirmedLocation(null)
      setAddressStatus('주소를 찾지 못했습니다. 역명, 도로명 주소, 건물명+지역명으로 다시 검색해주세요.')
    }
  }

  function handleAreaSearch(event) {
    event?.preventDefault()
    searchArea(activeCategory, confirmedLocation?.address || areaInput)
  }

  function removeRecentArea(area) {
    const nextRecentAreas = recentAreas.filter((recentArea) => recentArea !== area)
    setRecentAreas(nextRecentAreas)
    saveStorage(STORAGE_KEYS.recentAreas, nextRecentAreas)
  }

  function clearRecentAreas() {
    setRecentAreas([])
    saveStorage(STORAGE_KEYS.recentAreas, [])
  }

  function focusMap() {
    mapContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  useEffect(() => {
    let cancelled = false
    const timeoutId = setTimeout(() => {
      if (!cancelled) {
        setMapLoadStatus('failed')
        setMapDetail('지도 로딩 시간이 초과되었습니다.')
      }
    }, 10000)

    if (!hasMapKey || (!hasAreaCoordinates && !hasRestaurantCoordinates)) {
      clearTimeout(timeoutId)
      return undefined
    }

    loadNaverMapScript(naverMapClientId)
      .then((maps) => {
        clearTimeout(timeoutId)
        if (cancelled || !maps || !mapContainerRef.current) {
          return
        }

        const center = hasRestaurantCoordinates ? recommendation : areaLocation
        const map = initializeMap(mapContainerRef.current, {
          latitude: center.latitude,
          longitude: center.longitude,
          zoom: 16,
        })

        if (!map) {
          setMapLoadStatus('failed')
          setMapDetail('window.naver.maps.Map 객체를 생성하지 못했습니다.')
          return
        }

        markerRefs.current.forEach((marker) => marker?.setMap(null))
        markerRefs.current = []

        if (hasAreaCoordinates) {
          markerRefs.current.push(
            createMarker(map, {
              latitude: areaLocation.latitude,
              longitude: areaLocation.longitude,
              title: currentArea,
              kind: 'area',
            }),
          )
        }

        if (hasRestaurantCoordinates) {
          markerRefs.current.push(
            createMarker(map, {
              latitude: recommendation.latitude,
              longitude: recommendation.longitude,
              title: recommendation.name,
              kind: 'recommended',
            }),
          )
        }

        fitMapToLocations(map, [areaLocation, recommendation])
        setMapLoadStatus('지도 표시 완료')
        setMapDetail('')
      })
      .catch((error) => {
        clearTimeout(timeoutId)
        console.error('Naver map load failed:', error)
        setMapLoadStatus('failed')
        setMapDetail(error instanceof Error ? error.message : '지도 로드 실패')
      })

    return () => {
      cancelled = true
      clearTimeout(timeoutId)
    }
  }, [areaLocation, currentArea, hasAreaCoordinates, hasMapKey, hasRestaurantCoordinates, recommendation])

  return (
    <main className="app-shell">
      <section className="hero-section">
        <p className="eyebrow">지역 기반 점심 추천기</p>
        <h1>오늘 뭐 먹지?</h1>
        <p className="hero-description">
          원하는 지역을 검색하고, 근처 점심 메뉴를 랜덤으로 추천받아보세요.
        </p>
      </section>

      <section className="panel search-panel" aria-labelledby="area-search-title">
        <div className="section-heading">
          <h2 id="area-search-title">지역 검색</h2>
          <span>{currentArea ? `현재 지역: ${currentArea}` : '지역 검색 전'}</span>
        </div>
        <form className="area-form" onSubmit={handleAreaSearch}>
          <label className="field area-field">
            지역명 또는 주소
            <input
              type="text"
              value={areaInput}
              readOnly
              onClick={handleAddressSearch}
              placeholder="주소 검색 버튼을 눌러 위치를 선택해주세요."
            />
          </label>
          <label className="field radius-field">
            검색 반경
            <select value={radius} onChange={handleRadiusChange}>
              {radiusOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <button type="button" className="button secondary" onClick={handleAddressSearch}>
            주소 검색
          </button>
          <button type="submit" className="button primary" disabled={isSearching}>
            이 지역에서 찾기
          </button>
        </form>
        <p className="guide-text">
          정확한 추천을 위해 주소 검색에서 위치를 선택한 뒤 식당을 찾아주세요.
        </p>
        {addressStatus ? (
          <p className="selected-location warning">{addressStatus}</p>
        ) : null}
        {recentAreas.length > 0 ? (
          <div className="recent-block">
            <div className="recent-heading">
              <span>최근 검색 지역</span>
              <button type="button" className="text-button" onClick={clearRecentAreas}>
                전체 삭제
              </button>
            </div>
            <div className="recent-areas" aria-label="최근 검색 지역">
              {recentAreas.map((area) => (
                <span className="recent-chip" key={area}>
                  <button
                    type="button"
                    className="chip"
                    onClick={() => searchArea(activeCategory, area)}
                    disabled={isSearching}
                  >
                    {area}
                  </button>
                  <button
                    type="button"
                    className="remove-recent"
                    aria-label={`${area} 삭제`}
                    onClick={() => removeRecentArea(area)}
                  >
                    x
                  </button>
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className="panel category-panel" aria-labelledby="category-title">
        <div className="section-heading">
          <h2 id="category-title">카테고리</h2>
          <span>{apiStatus}</span>
        </div>
        <p className="guide-text">카테고리는 네이버 검색 키워드 기준으로 분류됩니다.</p>
        <div className="category-grid">
          {categories.map((category) => (
            <button
              type="button"
              key={category}
              className={category === activeCategory ? 'chip active' : 'chip'}
              onClick={() => searchArea(category)}
              disabled={!currentArea || isSearching}
            >
              {category}
            </button>
          ))}
        </div>
        <div className="status-line">
          <span>네이버 검색 결과: {searchCounts.total}개</span>
          <span>좌표 변환 성공: {searchCounts.geocoded}개</span>
          <span>현재 추천 후보: {searchCounts.candidates}개</span>
          <span>검색 반경: {getRadiusLabel(radius)}</span>
          <span>{mapStatus === '지도 표시 완료' ? mapStatus : getMapMessage(mapStatus)}</span>
        </div>
        {apiDetail ? <p className="detail-text">{apiDetail}</p> : null}
      </section>

      <section className="recommendation-zone" aria-live="polite">
        {recommendation ? (
          <article className="recommend-card">
            <div className="card-topline">
              <span>검색 카테고리: {activeCategory}</span>
              <span>{recommendation.source === 'naver' ? '네이버 검색 결과' : '샘플 데이터'}</span>
            </div>
            <h2>{recommendation.name}</h2>
            <dl className="recommend-info">
              <div>
                <dt>주소</dt>
                <dd>{recommendation.address || '주소 정보 없음'}</dd>
              </div>
            </dl>
            {recommendation.mapUrl ? (
              <a className="naver-link" href={recommendation.mapUrl} target="_blank" rel="noreferrer">
                네이버 검색 링크 열기
              </a>
            ) : null}
            <div className="card-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => recommendFromList()}
                disabled={!canRecommend}
              >
                다시 추천
              </button>
              <button type="button" className="button secondary" onClick={focusMap}>
                지도에서 보기
              </button>
            </div>
          </article>
        ) : (
          <div className="empty-recommendation">
            <span>지역을 검색해 주세요</span>
            <p>식당을 찾은 뒤 랜덤으로 하나를 추천해드릴게요.</p>
          </div>
        )}
      </section>

      <section className="panel map-panel" aria-labelledby="map-title">
        <div className="section-heading">
          <h2 id="map-title">네이버 지도</h2>
          <span>{mapStatus === '지도 표시 완료' ? mapStatus : getMapMessage(mapStatus)}</span>
        </div>
        <div className="map-frame">
          <div id="naver-map" ref={mapContainerRef} className="naver-map" />
          {mapStatus !== '지도 표시 완료' ? (
            <div className="map-placeholder">
              <strong>{getMapMessage(mapStatus)}</strong>
              {mapDetail ? <small>{mapDetail}</small> : null}
            </div>
          ) : null}
        </div>
      </section>
    </main>
  )
}

export default App
