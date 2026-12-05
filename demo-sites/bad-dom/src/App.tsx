import { useLayoutEffect } from 'react';
import { createBrowserRouter, Link, RouterProvider, useParams } from 'react-router';
import { Shell } from './layouts/Shell';
import { Home, Interior } from './pages/Portal';
import { routes } from './i18n/content';
import en from './pages/en';
import ar from './pages/ar';
import './styles/portal.css';

function Gateway({ missing = false }: { missing?: boolean }) {
  useLayoutEffect(()=>{
    document.documentElement.lang='en';
    document.documentElement.dir='ltr';
    document.title=missing?'Page not found | National Citizen Services Portal':'National Citizen Services Portal';
    document.querySelector('meta[name="description"]')?.setAttribute('content','Choose English or Arabic to explore citizen services.');
  },[missing]);
  return <main className="wrap gateway"><p className="eyebrow">NATIONAL CITIZEN SERVICES</p><h1>{missing ? 'Page not found' : 'National Citizen Services Portal'}</h1><p lang="ar" dir="rtl">بوابة الخدمات الوطنية للمواطنين</p><div className="actions"><Link className="button" to="/en">English</Link><Link className="button secondary" lang="ar" to="/ar">العربية</Link></div></main>;
}
function Portal({ id }: { id: string }) {
  const locale = useParams().locale;
  if (locale !== 'en' && locale !== 'ar') return <Gateway missing />;
  const l = locale === 'ar' ? ar : en;
  return <Shell key={`${l}:${id}`} l={l} id={id}>{id ? <Interior l={l} id={id}/> : <Home l={l}/>}</Shell>;
}
const router = createBrowserRouter([
  { path: '/', element: <Gateway/> },
  ...routes.map(([id]) => ({path: id ? `/:locale/${id}` : '/:locale', element: <Portal id={id}/> })),
  { path: '*', element: <Gateway missing/> },
]);
export default function App() { return <RouterProvider router={router}/>; }
