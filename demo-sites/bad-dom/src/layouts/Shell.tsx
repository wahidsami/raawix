import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, Globe2, Landmark, Menu, Search, X, ChevronDown, Mail, Phone } from 'lucide-react';
import { Link } from 'react-router';
import { name, routes, title, desc, tr, url, type Locale } from '../i18n/content';
import { SearchBar, Arrow } from '../components/UI';
const nav = ['','services/accessible-support','programs','news','about','help'];
let lastPortalPath = '';
const navLabel = (l:Locale,id:string) => id === 'services/accessible-support' ? tr(l,'Services','الخدمات') : id === 'programs' ? tr(l,'Programs','البرامج') : id === 'news' ? tr(l,'News','الأخبار') : id === 'about' ? tr(l,'About','عن البوابة') : title(l,id);
export function LanguageSwitcher({l,id}:{l:Locale;id:string}) {
  const other = l === 'ar' ? 'en' : 'ar';
  return <Link className="language" to={url(other,id)} lang={other} hrefLang={other}><Globe2 size={17} aria-hidden="true"/>{other === 'en' ? 'EN' : 'العربية'}</Link>;
}
function NavLinks({l,id}:{l:Locale;id:string}) {return nav.map(n=><Link key={n} to={url(l,n)} aria-current={n===id?'page':undefined}>{navLabel(l,n)}</Link>);}
export function DesktopNavigation({l,id}:{l:Locale;id:string}) {return <nav className="desktop-nav" aria-label={tr(l,'Main navigation','التنقل الرئيسي')}><NavLinks l={l} id={id}/></nav>;}
export function MobileNavigation({l,id}:{l:Locale;id:string}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  return <div className="mobile-nav"><button ref={trigger} className="icon-button" aria-haspopup="dialog" aria-label={tr(l,'Open navigation','فتح قائمة التنقل')} onClick={()=>dialog.current?.showModal()}><Menu size={23}/></button><dialog className="drawer" ref={dialog} aria-labelledby="drawer-title" onClose={()=>trigger.current?.focus()}><div className="drawer-head"><h2 id="drawer-title">{tr(l,'Navigation','التنقل')}</h2><button autoFocus className="icon-button" aria-label={tr(l,'Close navigation','إغلاق قائمة التنقل')} onClick={()=>dialog.current?.close()}><X size={22}/></button></div><nav aria-label={tr(l,'Main navigation','التنقل الرئيسي')} onClick={e=>{if((e.target as HTMLElement).closest('a'))dialog.current?.close();}}><NavLinks l={l} id={id}/>{['directory','resources','contact','accessibility'].map(n=><Link key={n} to={url(l,n)}>{title(l,n)}</Link>)}</nav></dialog></div>;
}
export function Brand({l}:{l:Locale}) {return <Link className="brand" to={url(l)}><span className="brand-icon"><Landmark size={26} strokeWidth={1.7} aria-hidden="true"/></span><span><strong>{name(l)}</strong><small>{tr(l,'PUBLIC SERVICES AUTHORITY','هيئة الخدمات العامة')}</small></span></Link>;}
export function SiteHeader({l,id}:{l:Locale;id:string}) {
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const searchButton=useRef<HTMLButtonElement>(null);
  const results=routes.filter(([key])=>`${title(l,key)} ${desc(l,key)}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <header className="site-header">
    <div className="utility"><div className="wrap"><span><Landmark size={15} aria-hidden="true"/>{tr(l,'An official public services portal','البوابة الرسمية للخدمات العامة')}</span><div><Link to={url(l,'accessibility')}>{tr(l,'Accessibility','إمكانية الوصول')}</Link><Link to={url(l,'contact')}>{title(l,'contact')}</Link></div></div></div>
    <div className="wrap header-main"><MobileNavigation l={l} id={id}/><Brand l={l}/><DesktopNavigation l={l} id={id}/><div className="header-actions"><button ref={searchButton} className="icon-button" aria-label={tr(l,'Search the portal','ابحث في البوابة')} aria-expanded={open} aria-controls="portal-search" onClick={()=>setOpen(!open)}>{open?<X size={20}/>:<Search size={20}/>}</button><LanguageSwitcher l={l} id={id}/></div></div>
    <div id="portal-search" hidden={!open} onKeyDown={e=>{if(e.key==='Escape'){setOpen(false);searchButton.current?.focus();}}} className="wrap header-search"><SearchBar label={tr(l,'Search the portal','ابحث في البوابة')} value={query} onChange={setQuery}/>{query.trim() && <ul>{results.length ? results.map(([key])=><li key={key}><Link to={url(l,key)} onClick={()=>setOpen(false)}>{title(l,key)}</Link></li>) : <li>{tr(l,'No matching pages.','لا توجد صفحات مطابقة.')}</li>}</ul>}</div>
  </header>;
}
export function SiteFooter({l}:{l:Locale}) {
  return <footer className="footer"><div className="wrap footer-grid"><div><Brand l={l}/><p>{tr(l,'Connecting citizens to the services, information and support they need.','نربط المواطنين بالخدمات والمعلومات والدعم الذي يحتاجون إليه.')}</p></div><div><h2>{tr(l,'Services and information','الخدمات والمعلومات')}</h2>{['services/accessible-support','programs','apply','news','directory','resources'].map(id=><Link key={id} to={url(l,id)}>{title(l,id)}</Link>)}</div><div><h2>{tr(l,'About and support','عن البوابة والدعم')}</h2>{['about','help','contact','feedback','accessibility'].map(id=><Link key={id} to={url(l,id)}>{title(l,id)}</Link>)}<Link to={`${url(l,'about')}#privacy`}>{tr(l,'Privacy & terms','الخصوصية والشروط')}</Link></div><div><h2>{tr(l,'Get in touch','تواصل معنا')}</h2><a href="tel:+966110000100"><Phone size={16} aria-hidden="true"/><bdi dir="ltr">+966 11 000 0100</bdi></a><a href="mailto:support@citizen.example"><Mail size={16} aria-hidden="true"/><bdi dir="ltr">support@citizen.example</bdi></a><Link to={url(l,'news')}>{tr(l,'Public media updates','التحديثات الإعلامية العامة')} <Arrow/></Link></div></div><div className="wrap footer-bottom"><span>© {new Date().getFullYear()} {name(l)}</span><button className="back-top" onClick={()=>{document.getElementById('main')?.focus({preventScroll:true});window.scrollTo(0,0);}}>{tr(l,'Back to top','العودة إلى الأعلى')} <ArrowUp size={16} aria-hidden="true"/></button></div></footer>;
}
export function Shell({l,id,children}:{l:Locale;id:string;children:ReactNode}) {
  const main=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    document.documentElement.lang=l;document.documentElement.dir=l==='ar'?'rtl':'ltr';
    document.title=id ? `${title(l,id)} | ${name(l)}` : name(l);
    let meta=document.querySelector('meta[name="description"]');
    if(!meta){meta=document.createElement('meta');meta.setAttribute('name','description');document.head.append(meta);}
    meta.setAttribute('content',desc(l,id));
    if(location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView(); else window.scrollTo(0,0);
    if(lastPortalPath && lastPortalPath!==url(l,id)) main.current?.focus({preventScroll:true});
    lastPortalPath=url(l,id);
    const widget = (window as unknown as { raawiAccessibilityWidget?: { state?: { setLocale?: (loc: string) => void } } }).raawiAccessibilityWidget;
    widget?.state?.setLocale?.(l);
  },[l,id]);
  return <><a className="skip" href="#main">{tr(l,'Skip to main content','انتقل إلى المحتوى الرئيسي')}</a><SiteHeader l={l} id={id}/><main id="main" tabIndex={-1} ref={main}>{children}</main><SiteFooter l={l}/></>;
}
