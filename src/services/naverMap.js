const NAVER_MAP_SCRIPT_ID = 'naver-map-script'

export const SAMPLE_COMPANY_LOCATION = {
  latitude: 37.5665,
  longitude: 126.978,
}

export function hasNaverMapClientId(clientId) {
  return Boolean(clientId && clientId !== 'your_naver_map_client_id')
}

export function loadNaverMapScript(clientId) {
  if (!hasNaverMapClientId(clientId)) {
    return Promise.resolve(null)
  }

  if (window.naver?.maps) {
    return Promise.resolve(window.naver.maps)
  }

  const existingScript = document.getElementById(NAVER_MAP_SCRIPT_ID)

  if (existingScript) {
    return new Promise((resolve, reject) => {
      existingScript.addEventListener('load', () => resolve(window.naver?.maps ?? null), {
        once: true,
      })
      existingScript.addEventListener('error', reject, { once: true })
    })
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.id = NAVER_MAP_SCRIPT_ID
    script.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(
      clientId,
    )}`
    script.async = true
    script.onload = () => resolve(window.naver?.maps ?? null)
    script.onerror = reject

    document.head.append(script)
  })
}

export function initializeMap(
  container,
  { latitude = SAMPLE_COMPANY_LOCATION.latitude, longitude = SAMPLE_COMPANY_LOCATION.longitude, zoom = 16 } = {},
) {
  if (!container || !window.naver?.maps) {
    return null
  }

  const center = new window.naver.maps.LatLng(latitude, longitude)

  return new window.naver.maps.Map(container, {
    center,
    zoom,
  })
}

export function createMarker(map, { latitude, longitude, title = '', kind = 'restaurant' }) {
  if (!map || !window.naver?.maps || !latitude || !longitude) {
    return null
  }

  const icon = kind === 'recommended'
    ? {
        content:
          '<div style="padding:8px 10px;border-radius:999px;background:#ff7f50;color:#fff;font-weight:800;box-shadow:0 8px 18px rgba(255,127,80,.35);">추천</div>',
      }
    : kind === 'area'
      ? {
          content:
            '<div style="padding:7px 10px;border-radius:999px;background:#352a22;color:#fff;font-weight:800;box-shadow:0 8px 18px rgba(53,42,34,.25);">지역</div>',
        }
      : undefined

  return new window.naver.maps.Marker({
    icon,
    map,
    position: new window.naver.maps.LatLng(latitude, longitude),
    title,
  })
}

export function fitMapToLocations(map, locations) {
  if (!map || !window.naver?.maps) {
    return
  }

  const validLocations = locations.filter((location) => location?.latitude && location?.longitude)

  if (validLocations.length === 0) {
    return
  }

  if (validLocations.length === 1) {
    map.setCenter(
      new window.naver.maps.LatLng(validLocations[0].latitude, validLocations[0].longitude),
    )
    return
  }

  const bounds = new window.naver.maps.LatLngBounds()
  validLocations.forEach((location) => {
    bounds.extend(new window.naver.maps.LatLng(location.latitude, location.longitude))
  })
  map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 })
}
