import { useState, type ReactNode } from 'react';
import { ArrowUpRight, ArrowRight, ChevronDown, Search } from 'lucide-react';
import { Link } from 'react-router';
import { desc, title, tr, url, type Locale } from '../i18n/content';
import photo0 from '../assets/story-0.webp';
import photo1 from '../assets/story-1.webp';
import photo2 from '../assets/story-2.webp';
import photo3 from '../assets/story-3.webp';
const photos = [photo0,photo1,photo2,photo3];
export const altText = (l: Locale,i: number) => [
  tr(l,'A service adviser reviews paperwork with a visitor','موظفة خدمات تراجع المستندات مع أحد الزوار'),
  tr(l,'Adult learners use laptops in a training room','متدربون بالغون يستخدمون حواسيب محمولة في قاعة تدريب'),
  tr(l,'A clinician consults with a visitor at a community clinic','طبيب يستشير إحدى الزائرات في عيادة مجتمعية'),
  tr(l,'Service staff review a digital application together','موظفو الخدمات يراجعون طلباً إلكترونياً معاً'),
][i];
export function Photo({src,alt,id,l}: {src:string;alt?:string;id?:string;l:Locale}) {
  const [failed,fail] = useState(false);
  return failed ? <div className="image-fallback">{tr(l,'Image unavailable','الصورة غير متاحة')}</div> : <img id={id} src={src} alt={alt} onError={() => fail(true)}/>;
}
export function StoryPhoto({i,l,id,defect}: {i:number;l:Locale;id?:string;defect?:'missing'|'generic'}) {
  return <Photo src={photos[i]} l={l} id={id} alt={defect === 'missing' ? undefined : defect === 'generic' ? tr(l,'Photo','صورة') : altText(l,i)}/>;
}
export function SearchBar({label,value,onChange,onSubmit,button,placeholder}: {label:string;value:string;onChange:(s:string)=>void;onSubmit?:()=>void;button?:string;placeholder?:string}) {
  const field = <label className="search-field"><Search size={20} aria-hidden="true"/><span className="sr-only">{label}</span><input type="search" value={value} placeholder={placeholder ?? label} onChange={e=>onChange(e.target.value)}/></label>;
  return onSubmit ? <form role="search" aria-label={label} className="searchbar" onSubmit={e=>{e.preventDefault();onSubmit();}}>{field}<button className="button">{button}</button></form> : <div className="searchbar">{field}</div>;
}
export function Breadcrumbs({l,id}:{l:Locale;id:string}) {
  return <nav aria-label={tr(l,'Breadcrumb','مسار التنقل')} className="crumb"><Link to={url(l)}>{title(l,'')}</Link><span aria-hidden="true">/</span><span aria-current="page">{title(l,id)}</span></nav>;
}
export function PageHeader({l,id}:{l:Locale;id:string}) {return <header className="page-header"><div className="wrap"><Breadcrumbs l={l} id={id}/><h1>{title(l,id)}</h1><p>{desc(l,id)}</p></div></header>;}
export function ContentSection({title,children}: {title:string;children:ReactNode}) {return <section className="content-section"><h2>{title}</h2>{children}</section>;}
export function ServiceCard({l,id,icon,copy}: {l:Locale;id:string;icon:ReactNode;copy?:string}) {
  return <article className="card service"><div className="icon-box">{icon}</div><h3><Link to={url(l,id)}>{title(l,id)}</Link></h3><p>{copy ?? desc(l,id)}</p><ArrowUpRight className="card-arrow" size={19} aria-hidden="true"/></article>;
}
export function ProgramCard({heading,category,copy,children,defectId}: {heading:string;category:string;copy:string;children:ReactNode;defectId?:string}) {
  return <article className="card media-card">{children}<div><span className="tag">{category}</span><h3>{heading}</h3><p id={defectId} className={defectId ? 'contrast-fixture' : undefined}>{copy}</p></div></article>;
}
export function NewsCard({heading,date,copy,children}: {heading:string;date:ReactNode;copy:string;children:ReactNode}) {
  return <article className="card media-card">{children}<div><div className="date">{date}</div><h3>{heading}</h3><p>{copy}</p></div></article>;
}
export function ResourceCard({heading,copy,children}: {heading:string;copy:string;children:ReactNode}) {
  return <article className="card media-card">{children}<div><h3>{heading}</h3><p>{copy}</p></div></article>;
}
export function FormField({id,label,type='text',bad=false}: {id:string;label:string;type?:string;bad?:boolean}) {
  return <div className="field">{bad ? <span>{label}</span> : <label htmlFor={id}>{label}</label>}{type === 'textarea' ? <textarea id={id} name={id} rows={4} required/> : <input id={id} name={id} type={type} dir={['email','tel'].includes(type) ? 'ltr' : undefined} required={type !== 'file'} maxLength={type === 'file' ? undefined : 160}/>}</div>;
}
export function SelectField({id,label,options,bad=false}: {id:string;label:string;options:string[];bad?:boolean}) {
  return <div className="field">{bad ? <span>{label}</span> : <label htmlFor={id}>{label}</label>}<select id={id} name={id} required>{options.map((o,i)=><option key={o} value={i===0?'':o}>{o}</option>)}</select></div>;
}
export function CheckboxField({id,label}: {id:string;label:string}) {return <label className="check"><input id={id} name={id} type="checkbox" required/>{label}</label>;}
export function AlertMessage({children}: {children:ReactNode}) {return <p role="status" className="alert">{children}</p>;}
export function Pagination({l,page,total,set,id}: {l:Locale;page:number;total:number;set:(p:number)=>void;id?:string}) {
  return total < 2 ? null : <nav className="pagination" aria-label={tr(l,'Pagination','ترقيم الصفحات')}>{Array.from({length:total},(_,i)=><button type="button" key={i} id={id && i===1 ? id : undefined} className={id && i===1 ? 'focus-fixture' : undefined} aria-current={page===i+1?'page':undefined} aria-label={`${tr(l,'Page','صفحة')} ${i+1}`} onClick={()=>set(i+1)}>{i+1}</button>)}</nav>;
}
export function FAQAccordion({items}: {items:readonly (readonly [string,string])[]}) {return <div className="accordion">{items.map(([q,a])=><details key={q}><summary>{q}<ChevronDown size={19} aria-hidden="true"/></summary><p>{a}</p></details>)}</div>;}
export function Arrow(){return <ArrowRight className="directional" size={17} aria-hidden="true"/>;}
