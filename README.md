# Lunch

## Naver API Debug

1. `.env`에 아래 값이 있는지 확인합니다. 실제 값은 커밋하지 않습니다.

```env
VITE_NAVER_MAP_CLIENT_ID=
NAVER_SEARCH_CLIENT_ID=
NAVER_SEARCH_CLIENT_SECRET=
NAVER_MAP_CLIENT_ID=
NAVER_MAP_CLIENT_SECRET=
```

2. 개발 서버를 실행합니다.

```bash
npm run dev
```

3. 서버 콘솔에서 환경변수 존재 여부가 `true`인지 확인합니다. 실제 값은 출력하지 않습니다.

```text
NAVER_SEARCH_CLIENT_ID exists: true
NAVER_SEARCH_CLIENT_SECRET exists: true
NAVER_MAP_CLIENT_ID exists: true
NAVER_MAP_CLIENT_SECRET exists: true
VITE_NAVER_MAP_CLIENT_ID exists: true
```

4. 브라우저에서 테스트 엔드포인트를 엽니다.

```text
http://localhost:4000/api/test-naver?query=신사역%20맛집
http://localhost:4000/api/geocode?query=신사역
```

5. 응답의 `success`가 `true`이면 네이버 검색 API 호출은 정상입니다.

프론트는 네이버 API를 직접 호출하지 않고 Vite proxy를 통해 `/api/restaurants`만 호출합니다.

## Vite Template

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
