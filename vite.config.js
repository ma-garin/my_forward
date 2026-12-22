import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'fs'

// バージョンの出どころは package.json 1 つ。画面と Android の両方がここを見る
// （2 箇所に書くと、片方だけ上げたときにインストーラと画面で別の版が出る）
const APP_VERSION = JSON.parse(readFileSync('./package.json', 'utf-8')).version

// Android アプリ用のビルドか（npm run build:android から立てる）
const IS_CAPACITOR = process.env.BUILD_TARGET === 'capacitor'

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    // 画面のテストは 1 件に数秒かかる。CI の遅い機械でも時間切れで落とさない
    testTimeout: 30_000,
  },
  // Android（Capacitor）は WebView がアプリのルートから配信するので base を分ける。
  // GitHub Pages は /my_forward/ 配下なので、そちらは従来どおり。
  // Service Worker も Capacitor では不要（更新はアプリの再インストールで行う）。
  base: IS_CAPACITOR ? './' : '/my_forward/',
  plugins: [
    react(),
    ...(IS_CAPACITOR ? [] : [VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: '資産管理',
        short_name: '資産管理',
        description: '個人資産管理アプリ',
        theme_color: '#263238',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/my_forward/',
        lang: 'ja',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // ホーム画面のアイコン長押しから支出入力へ直行する（アプリ版の
        // App Shortcuts と同じ入り口。受けるのは App.jsx の ?add=1）
        shortcuts: [
          {
            name: '支出を追加',
            short_name: '支出を追加',
            url: '/my_forward/?add=1',
            icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        // bcmap は給与明細 PDF の日本語の文字コード表。電波の無い所で
        // 初めて取り込むときにも要るので、先に持っておく
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico,bcmap}'],
        // フォントは 3 本で約 3MB あるので先読みせず、使ったときに控える。
        // ファイル名は中身ごとに変わるので、控えが古くなることは無い
        runtimeCaching: [{
          urlPattern: /\.woff2$/,
          handler: 'CacheFirst',
          options: {
            cacheName: 'fonts',
            // 版が変わって使わなくなった分を残し続けない
            expiration: { maxEntries: 6 },
            cacheableResponse: { statuses: [200] },
          },
        }],
      },
    })]),
  ],
  build: {
    rollupOptions: {
      plugins: [
        {
          name: 'resolve-prop-types-secret',
          resolveId(source, importer) {
            if (source === './lib/ReactPropTypesSecret' && importer?.includes('prop-types')) {
              return '\0virtual:ReactPropTypesSecret'
            }
            return null
          },
          load(id) {
            if (id === '\0virtual:ReactPropTypesSecret') {
              return `var ReactPropTypesSecret = 'SECRET_DO_NOT_PASS_THIS_OR_YOU_WILL_BE_FIRED';\nmodule.exports = ReactPropTypesSecret;\n`
            }
            return null
          },
        },
      ],
    },
  },
})
