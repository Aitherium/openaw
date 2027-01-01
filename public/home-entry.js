// Bridges the pure ESM search-core and generated ecosystem/awpack catalog into openAW without inline scripts.
import { tokens, rankDocs, cap, moreLabel } from './search-core.js?v=350f34be'
import { ECOSYSTEM_CATALOG } from './ecosystem-catalog.js?v=7cbe35ae'

window.__openawSearchCore = Object.freeze({ tokens, rankDocs, cap, moreLabel })
window.__openawEcosystem = ECOSYSTEM_CATALOG
try { window.dispatchEvent(new CustomEvent('openaw:catalog-ready')) } catch (_) {}
