// 빌드 시 assets/ 폴더의 이미지가 data URI로 들어온다. asset('char/idol-ari-neutral.webp')
import assets from 'virtual:assets';
export function asset(name) { return assets[name] || ''; }
export function assetNames(prefix = '') { return Object.keys(assets).filter((k) => k.startsWith(prefix)); }
