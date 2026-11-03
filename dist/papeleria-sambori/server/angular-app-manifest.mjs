
export default {
  bootstrap: () => import('./main.server.mjs').then(m => m.default),
  baseHref: '/',
  criticalCssPlans: [[1,"/styles-RRNCLTBT.css",125,["body","button","input"],[],[[5,"*","{box-sizing:border-box}",[0]],[5,["html",1],"{margin:0;min-height:100%;background:#fff}",[0,0]],[5,1,"{overflow-x:hidden}",[0]],[5,[2,3],"{font:inherit}",[3,3]]]]],
  locale: undefined,
  routes: [
  {
    "renderMode": 2,
    "route": "/"
  }
],
  entryPointToBrowserMapping: undefined,
  assets: {
    'index.csr.html': {size: 845, hash: '751d1991a656ccad', text: () => import('./assets-chunks/index_csr_html.mjs').then(m => m.default)},
    'index.server.html': {size: 954, hash: 'e53e4a2189bc70ab', text: () => import('./assets-chunks/index_server_html.mjs').then(m => m.default)},
    'index.html': {size: 64806, hash: '900b47f38ab8c677', text: () => import('./assets-chunks/index_html.mjs').then(m => m.default)}
  },
};
