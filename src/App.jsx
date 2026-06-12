import { useEffect, useRef, useState } from 'react'
import './App.css'
import { categories, restaurants } from './data/restaurants'
import {
  createMarker,
  fitMapToLocations,
  hasNaverMapClientId,
  initializeMap,
  loadNaverMapScript,
} from './services/naverMap'
import { fetchNearbyRestaurants } from './services/restaurantSearchApi'
import { hasCoordinates } from './utils/distance'
import {
  getRecommendationCandidates,
  recommendRestaurant,
} from './utils/recommendRestaurant'

const STORAGE_KEYS = {
  favorites: 'lunch-favorite-restaurant-ids',
  excluded: 'lunch-excluded-restaurant-ids',
  history: 'lunch-recommendation-history',
  currentArea: 'lunch-current-area',
  recentAreas: 'lunch-recent-areas',
}

const priceFilters = ['전체', '1만원 이하', '1~1.5만원', '1.5만원 이상']
const distanceFilters = ['전체', '도보 5분 이내', '도보 10분 이내']
const naverMapClientId = import.meta.env.VITE_NAVER_MAP_CLIENT_ID

const defaultFilters = {
  price: '전체',
  distance: '전체',
  solo: false,
  quick: false,
}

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

function createHistoryItem(restaurant) {
  return {
    id: `${restaurant.id}-${Date.now()}`,
    restaurantId: restaurant.id,
    name: restaurant.name,
    category: restaurant.category,
    mainMenus: restaurant.mainMenus,
    recommendedAt: new Date().toLocaleString('ko-KR', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
  }
}

function hasRestaurantLocation(restaurant) {
  return hasCoordinates(restaurant)
}

function getMapMessage(mapStatus) {
  if (mapStatus === 'missingKey') {
    return '지도 API 키를 설정하면 지도를 볼 수 있습니다.'
  }

  if (mapStatus === 'missingLocation') {
    return '위치 정보 준비 중'
  }

  if (mapStatus === 'missingArea') {
    return '지역을 먼저 검색하면 주변 식당을 추천해드릴게요.'
  }

  if (mapStatus === 'loading') {
    return '지도를 불러오는 중입니다.'
  }

  if (mapStatus === 'error') {
    return '지도를 불러오지 못했습니다. API 키와 도메인 설정을 확인해주세요.'
  }

  return '추천을 받으면 식당 위치를 지도에 표시합니다.'
}

function getAreaLabel(area) {
  if (!area) {
    return '지역을 먼저 검색하면 주변 식당을 추천해드릴게요.'
  }

  return `현재 기준 지역: ${area}`
}

function getApiStatusText(searchStatus) {
  if (searchStatus === 'idle') {
    return '지역 검색 전'
  }

  if (searchStatus === 'loading') {
    return '검색 중'
  }

  if (searchStatus === 'success') {
    return '검색 완료'
  }

  if (searchStatus === 'fallback') {
    return 'API 실패, 샘플 데이터 사용 중'
  }

  if (searchStatus === 'empty') {
    return '검색 결과 없음'
  }

  return '지역 검색 전'
}

function addRecentArea(areas, area) {
  return [area, ...areas.filter((recentArea) => recentArea !== area)].slice(0, 5)
}

function App() {
  const mapContainerRef = useRef(null)
  const markerRefs = useRef([])
  const initialArea = loadStorage(STORAGE_KEYS.currentArea, '')
  const initialRecentAreas = loadStorage(STORAGE_KEYS.recentAreas, [])
  const [activeCategory, setActiveCategory] = useState('전체')
  const [areaInput, setAreaInput] = useState(initialArea)
  const [currentArea, setCurrentArea] = useState(initialArea)
  const [recentAreas, setRecentAreas] = useState(initialRecentAreas)
  const [areaLocation, setAreaLocation] = useState({ name: initialArea, address: initialArea })
  const [restaurantPool, setRestaurantPool] = useState(() => restaurants)
  const [filters, setFilters] = useState(defaultFilters)
  const [recommendation, setRecommendation] = useState(null)
  const [searchStatus, setSearchStatus] = useState('idle')
  const [searchMessage, setSearchMessage] = useState('샘플 데이터 사용 중')
  const [mapReadyRestaurantId, setMapReadyRestaurantId] = useState(null)
  const [mapErrorRestaurantId, setMapErrorRestaurantId] = useState(null)
  const [previousId, setPreviousId] = useState(null)
  const [message, setMessage] = useState('')
  const [favoriteIds, setFavoriteIds] = useState(() =>
    loadStorage(STORAGE_KEYS.favorites, []),
  )
  const [excludedIds, setExcludedIds] = useState(() =>
    loadStorage(STORAGE_KEYS.excluded, []),
  )
  const [history, setHistory] = useState(() =>
    loadStorage(STORAGE_KEYS.history, []),
  )

  const candidateCount = getRecommendationCandidates(restaurantPool, {
    category: activeCategory,
    filters,
    excludedIds,
  }).length
  const favoriteRestaurants = restaurantPool.filter((restaurant) =>
    favoriteIds.includes(restaurant.id),
  )
  const excludedRestaurants = restaurantPool.filter((restaurant) =>
    excludedIds.includes(restaurant.id),
  )
  const isFavorite = recommendation
    ? favoriteIds.includes(recommendation.id)
    : false
  const hasArea = Boolean(currentArea)
  const hasAreaMapLocation = hasCoordinates(areaLocation)
  const canShowMap =
    hasNaverMapClientId(naverMapClientId) && hasAreaMapLocation
  const mapKey = `${areaLocation.latitude ?? 'none'}-${areaLocation.longitude ?? 'none'}-${recommendation?.id ?? 'none'}-${restaurantPool.length}`
  const mapStatus = !hasArea
    ? 'missingArea'
    : !hasNaverMapClientId(naverMapClientId)
      ? 'missingKey'
      : !canShowMap
        ? 'missingLocation'
        : mapErrorRestaurantId === mapKey
          ? 'error'
          : mapReadyRestaurantId === mapKey
            ? 'ready'
            : 'loading'

  useEffect(() => {
    saveStorage(STORAGE_KEYS.favorites, favoriteIds)
  }, [favoriteIds])

  useEffect(() => {
    saveStorage(STORAGE_KEYS.excluded, excludedIds)
  }, [excludedIds])

  useEffect(() => {
    saveStorage(STORAGE_KEYS.history, history)
  }, [history])

  useEffect(() => {
    let cancelled = false

    if (!canShowMap) {
      return undefined
    }

    loadNaverMapScript(naverMapClientId)
      .then((maps) => {
        if (cancelled || !maps || !mapContainerRef.current) {
          return
        }

        const map = initializeMap(mapContainerRef.current, {
          latitude: areaLocation.latitude,
          longitude: areaLocation.longitude,
        })

        if (!map) {
          setMapErrorRestaurantId(mapKey)
          return
        }

        markerRefs.current.forEach((marker) => marker?.setMap(null))
        markerRefs.current = []

        markerRefs.current.push(
          createMarker(map, {
            latitude: areaLocation.latitude,
            longitude: areaLocation.longitude,
            title: currentArea || '검색 지역',
            kind: 'area',
          }),
        )

        restaurantPool.forEach((restaurant) => {
          if (!hasRestaurantLocation(restaurant) || restaurant.id === recommendation?.id) {
            return
          }

          markerRefs.current.push(
            createMarker(map, {
              latitude: restaurant.latitude,
              longitude: restaurant.longitude,
              title: restaurant.name,
            }),
          )
        })

        if (hasRestaurantLocation(recommendation)) {
          markerRefs.current.push(
            createMarker(map, {
              latitude: recommendation.latitude,
              longitude: recommendation.longitude,
              title: recommendation.name,
              kind: 'recommended',
            }),
          )
        }

        fitMapToLocations(map, [areaLocation, ...restaurantPool, recommendation])
        setMapErrorRestaurantId(null)
        setMapReadyRestaurantId(mapKey)
      })
      .catch(() => {
        if (!cancelled) {
          setMapErrorRestaurantId(mapKey)
        }
      })

    return () => {
      cancelled = true
    }
  }, [areaLocation, canShowMap, currentArea, mapKey, recommendation, restaurantPool])

  function updateFilter(name, value) {
    setFilters((currentFilters) => ({
      ...currentFilters,
      [name]: value,
    }))
    setMessage('필터를 바꿨어요. 다시 추천을 눌러주세요.')
  }

  function handleRecommend(
    category = activeCategory,
    nextExcludedIds = excludedIds,
    nextRestaurantPool = restaurantPool,
  ) {
    const nextRestaurant = recommendRestaurant(nextRestaurantPool, {
      category,
      filters,
      excludedIds: nextExcludedIds,
      previousId,
    })

    setActiveCategory(category)

    if (!nextRestaurant) {
      setRecommendation(null)
      setMessage('조건에 맞는 식당이 없어요. 필터나 제외 목록을 줄여보세요.')
      return
    }

    setRecommendation(nextRestaurant)
    setPreviousId(nextRestaurant.id)
    setMessage('')
    setHistory((currentHistory) => [
      createHistoryItem(nextRestaurant),
      ...currentHistory,
    ].slice(0, 20))
  }

  async function handleSearch(category = activeCategory, area = currentArea) {
    const nextArea = area.trim()

    if (!nextArea) {
      setMessage('지역을 먼저 검색하면 주변 식당을 추천해드릴게요.')
      return
    }

    const nextRecentAreas = addRecentArea(recentAreas, nextArea)

    setCurrentArea(nextArea)
    setAreaInput(nextArea)
    setRecentAreas(nextRecentAreas)
    saveStorage(STORAGE_KEYS.currentArea, nextArea)
    saveStorage(STORAGE_KEYS.recentAreas, nextRecentAreas)
    setActiveCategory(category)
    setSearchStatus('loading')
    setSearchMessage('검색 중')

    const result = await fetchNearbyRestaurants({
      keyword: '점심',
      category,
      area: nextArea,
    })

    setAreaLocation(result.areaLocation)
    setRestaurantPool(result.restaurants)
    setSearchStatus(result.status)
    setSearchMessage(result.message)
    handleRecommend(category, excludedIds, result.restaurants)
  }

  function submitAreaSearch(event) {
    event.preventDefault()
    handleSearch(activeCategory, areaInput)
  }

  function toggleFavorite(restaurantId) {
    setFavoriteIds((currentIds) =>
      currentIds.includes(restaurantId)
        ? currentIds.filter((id) => id !== restaurantId)
        : [...currentIds, restaurantId],
    )
  }

  function excludeRecommendation() {
    if (!recommendation) {
      return
    }

    const nextExcludedIds = excludedIds.includes(recommendation.id)
      ? excludedIds
      : [...excludedIds, recommendation.id]

    setExcludedIds(nextExcludedIds)
    handleRecommend(activeCategory, nextExcludedIds)
  }

  function clearExcludedRestaurants() {
    setExcludedIds([])
    setMessage('제외 목록을 초기화했어요.')
  }

  return (
    <main className="app-shell">
      <section className="hero-section">
        <p className="eyebrow">회사 근처 점심 메뉴 추천기</p>
        <h1>오늘 뭐 먹지?</h1>
        <p className="hero-description">
          원하는 지역을 검색하고, 근처 점심 메뉴를 랜덤으로 추천받아보세요.
        </p>
        <div className="current-location">
          <strong>기준 지역</strong>
          <span>{getAreaLabel(currentArea)}</span>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className="button primary"
            onClick={() => handleSearch('전체')}
            disabled={!hasArea || searchStatus === 'loading'}
          >
            전체 랜덤 추천
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => handleSearch(activeCategory)}
            disabled={!hasArea || searchStatus === 'loading'}
          >
            선택 카테고리 추천
          </button>
        </div>
      </section>

      <section className="panel location-panel" aria-labelledby="location-title">
        <div className="section-heading">
          <h2 id="location-title">지역 검색</h2>
          <span>{hasArea ? currentArea : '지역 검색 전'}</span>
        </div>
        {!hasArea ? (
          <p className="location-alert">지역을 먼저 검색하면 주변 식당을 추천해드릴게요.</p>
        ) : null}
        <form className="area-form" onSubmit={submitAreaSearch}>
          <label className="field area-field">
            지역명 또는 주소 입력
            <input
              type="text"
              value={areaInput}
              onChange={(event) => setAreaInput(event.target.value)}
              placeholder="예) 역삼역 / 강남역 / 성수동 / 서울 강남구 테헤란로"
            />
          </label>
          <button
            type="submit"
            className="button primary"
            disabled={!areaInput.trim() || searchStatus === 'loading'}
          >
            지역 검색
          </button>
        </form>
        {recentAreas.length > 0 ? (
          <div className="recent-areas" aria-label="최근 검색 지역">
            {recentAreas.map((area) => (
              <button
                type="button"
                key={area}
                className="chip"
                onClick={() => handleSearch(activeCategory, area)}
                disabled={searchStatus === 'loading'}
              >
                {area}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <section className="panel category-panel" aria-labelledby="category-title">
        <div className="section-heading">
          <h2 id="category-title">카테고리별 랜덤 추천</h2>
          <span>{activeCategory} · 검색 결과 {restaurantPool.length}곳</span>
        </div>
        <div className="category-grid">
          {categories.map((category) => (
            <button
              type="button"
              key={category}
              className={
                category === activeCategory
                  ? 'chip category-chip active'
                  : 'chip category-chip'
              }
              onClick={() => handleSearch(category)}
              disabled={!hasArea || searchStatus === 'loading'}
            >
              {category}
            </button>
          ))}
        </div>
      </section>

      <section className="panel search-panel" aria-labelledby="search-title">
        <div className="section-heading">
          <h2 id="search-title">네이버 지역 검색</h2>
          <span>{getApiStatusText(searchStatus)}</span>
        </div>
        <div className="search-summary">
          <p>{searchMessage}</p>
          <strong>현재 추천 데이터 {restaurantPool.length}곳</strong>
          <button
            type="button"
            className="button secondary"
            onClick={() => handleSearch(activeCategory)}
            disabled={!hasArea || searchStatus === 'loading'}
          >
            지역 기준 검색
          </button>
        </div>
      </section>

      <section className="panel filters-panel" aria-labelledby="filters-title">
        <div className="section-heading">
          <h2 id="filters-title">필터</h2>
          <span>후보 {candidateCount}곳</span>
        </div>
        <div className="filter-grid">
          <label className="field">
            가격대
            <select
              value={filters.price}
              onChange={(event) => updateFilter('price', event.target.value)}
            >
              {priceFilters.map((filter) => (
                <option key={filter}>{filter}</option>
              ))}
            </select>
          </label>
          <label className="field">
            거리
            <select
              value={filters.distance}
              onChange={(event) => updateFilter('distance', event.target.value)}
            >
              {distanceFilters.map((filter) => (
                <option key={filter}>{filter}</option>
              ))}
            </select>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={filters.solo}
              onChange={(event) => updateFilter('solo', event.target.checked)}
            />
            혼밥 가능
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={filters.quick}
              onChange={(event) => updateFilter('quick', event.target.checked)}
            />
            빠른 식사 가능
          </label>
        </div>
      </section>

      <section className="recommendation-zone" aria-live="polite">
        {message ? <p className="notice">{message}</p> : null}
        {recommendation ? (
          <article className="recommend-card">
            <div className="card-topline">
              <span>{recommendation.category}</span>
              <strong>{recommendation.openStatus}</strong>
              <span>{recommendation.source === 'naver' ? '네이버 검색' : '샘플 데이터'}</span>
            </div>
            <h2>{recommendation.name}</h2>
            <p className="card-description">{recommendation.description}</p>
            <div className="menu-box">
              <span>대표 메뉴</span>
              <strong>{recommendation.mainMenus.join(' · ')}</strong>
            </div>
            <dl className="info-grid">
              <div>
                <dt>가격대</dt>
                <dd>{recommendation.priceRange}</dd>
              </div>
              <div>
                <dt>거리</dt>
                <dd>{recommendation.distance}</dd>
              </div>
              <div>
                <dt>평점</dt>
                <dd>{recommendation.rating.toFixed(1)}</dd>
              </div>
              <div>
                <dt>주소</dt>
                <dd>{recommendation.address}</dd>
              </div>
            </dl>
            <div className="tag-list">
              {recommendation.tags.map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
            <div className="card-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => handleRecommend(activeCategory)}
              >
                다시 추천
              </button>
              <button
                type="button"
                className="button ghost"
                onClick={excludeRecommendation}
              >
                후보에서 제외
              </button>
              <button
                type="button"
                className="button favorite"
                onClick={() => toggleFavorite(recommendation.id)}
              >
                {isFavorite ? '즐겨찾기 해제' : '즐겨찾기'}
              </button>
            </div>
          </article>
        ) : (
          <div className="empty-recommendation">
            <span>점심 룰렛 대기중</span>
            <p>버튼을 누르면 오늘의 점심 후보를 골라드려요.</p>
          </div>
        )}
      </section>

      <section className="panel map-panel" aria-labelledby="map-title">
        <div className="section-heading">
          <h2 id="map-title">추천 식당 지도</h2>
          <span>네이버 지도 연동 준비</span>
        </div>
        <div className="map-frame">
          {canShowMap ? <div ref={mapContainerRef} className="naver-map" /> : null}
          {mapStatus !== 'ready' ? (
            <div className="map-placeholder">
              <strong>{getMapMessage(mapStatus)}</strong>
              <p>
                지역 좌표 변환에 실패해도 식당 목록과 랜덤 추천은 계속 사용할 수 있습니다.
              </p>
            </div>
          ) : null}
        </div>
      </section>

      <section className="lists-layout">
        <div className="panel list-panel">
          <div className="section-heading">
            <h2>즐겨찾기</h2>
            <span>{favoriteRestaurants.length}곳</span>
          </div>
          {favoriteRestaurants.length > 0 ? (
            <ul className="restaurant-list">
              {favoriteRestaurants.map((restaurant) => (
                <li key={restaurant.id}>
                  <div>
                    <strong>{restaurant.name}</strong>
                    <p>{restaurant.mainMenus.join(' · ')}</p>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => toggleFavorite(restaurant.id)}
                  >
                    해제
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-text">마음에 드는 식당을 저장해보세요.</p>
          )}
        </div>

        <div className="panel list-panel">
          <div className="section-heading">
            <h2>오늘 제외 목록</h2>
            <button type="button" className="text-button" onClick={clearExcludedRestaurants}>
              제외 초기화
            </button>
          </div>
          {excludedRestaurants.length > 0 ? (
            <ul className="restaurant-list compact">
              {excludedRestaurants.map((restaurant) => (
                <li key={restaurant.id}>
                  <div>
                    <strong>{restaurant.name}</strong>
                    <p>{restaurant.category}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-text">제외한 식당이 없어요.</p>
          )}
        </div>
      </section>

      <section className="panel history-panel">
        <div className="section-heading">
          <h2>오늘의 추천 히스토리</h2>
          <span>최신순</span>
        </div>
        {history.length > 0 ? (
          <ol className="history-list">
            {history.map((item) => (
              <li key={item.id}>
                <span>{item.recommendedAt}</span>
                <strong>{item.name}</strong>
                <p>
                  {item.category} · {item.mainMenus.join(' · ')}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="empty-text">아직 추천 기록이 없어요.</p>
        )}
      </section>
    </main>
  )
}

export default App
