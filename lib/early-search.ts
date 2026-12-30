/**
 * Asking for search before the palette's code has arrived.
 *
 * The header's button is in the static HTML. On a cold phone visit it is on
 * screen seconds before React owns the page, and the palette lands another
 * 0.9-1.9s after that (live site, 2026-12-30). A tap in that time was lost. This
 * keeps it as `data-search-waiting` on <html>, which also lights the button.
 *
 * The LAST thing done decides: a click anywhere else, Escape, Back or leaving the
 * page takes it back, so search never opens over somebody who moved on.
 *
 * Blocking and inline, in app/layout.tsx: it has to exist before the button does.
 */
export const EARLY_SEARCH_SCRIPT = `(function(){
var html=document.documentElement,events=['click','keydown','popstate','pagehide'];
function onEvent(e){
var ask=false;
if(e.type==='keydown'&&e.key!=='Escape'){
if(e.key!=='k'||!(e.metaKey||e.ctrlKey))return;
e.preventDefault();
ask=!html.hasAttribute('data-search-waiting')
}else if(e.type==='click')ask=!!(e.target.closest&&e.target.closest('[data-search-button]'));
html.toggleAttribute('data-search-waiting',ask)
}
events.forEach(function(t){addEventListener(t,onEvent,true)});
window.__endEarlySearch=function(){events.forEach(function(t){removeEventListener(t,onEvent,true)})}
})()`

/**
 * The palette is here: stop listening, and say whether somebody is waiting for
 * it. From now on the button and the shortcut are its own business.
 */
export function takeEarlySearch(): boolean {
  const { __endEarlySearch: end } = window as Window & {
    __endEarlySearch?: () => void
  }
  end?.()
  const html = document.documentElement
  const waiting = html.hasAttribute('data-search-waiting')
  html.removeAttribute('data-search-waiting')
  return waiting
}
