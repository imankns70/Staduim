import { Check, LockKeyhole, Star } from 'lucide-react';
import ball from './Football.svg';
import footballer from './Footballer.svg';
import { useId } from 'react';

export function Ball() {
  return <img className="ball" src={ball} alt=""/>;
}

export function Footballer() {
  return <img className="footballer" src={footballer} alt="فوتبالیست با توپ زیر بغل" width="240" height="300"/>;
}

export function Jersey({ red = false }: { red?: boolean }) {
  const id = useId();
  return <svg aria-hidden="true" className="jersey" viewBox="0 0 120 116">
    <defs>
      <linearGradient id={id} x2=".6" y2="1">
        <stop stopColor={red ? '#ff9468' : '#75efff'}/>
        <stop offset=".45" stopColor={red ? '#ff4063' : '#387aff'}/>
        <stop offset="1" stopColor={red ? '#bd134a' : '#2a31ac'}/>
      </linearGradient>
    </defs>
    <path fill="#162653" d="M41 10h38v29H41z"/>
    <path fill={`url(#${id})`} stroke={red ? '#ffb9a1' : '#91e5ff'} strokeWidth="2" strokeLinejoin="round"
      d="M42 7Q60 33 78 7L101 17 117 48 95 61 89 50 91 105Q60 111 29 105L31 50 25 61 3 48 19 17Z"/>
    <path d="M35 11Q60 47 85 11L78 7Q60 30 42 7ZM6 42L28 55 25 61 3 48ZM114 42L92 55 95 61 117 48Z" fill="white"/>
    <path d="M31 52L27 27 37 56 35 93 56 104 30 102ZM89 50L92 33 81 62 87 101 91 104Z" fill="#150547" opacity=".24"/>
    <path d="M44 36H54V103H44ZM66 36H76V103H66Z" fill="white" opacity=".13"/>
    <path fill="#fff3a5" d="M74 38l2.7 5.2 6 1-4.5 4.2 1.1 6-5.3-3-5.3 3 1-6-4.4-4.2 6-1z"/>
  </svg>;
}

export function Cup() {
  const id = useId();
  return <svg aria-hidden="true" className="cup" viewBox="0 0 120 120">
    <defs><linearGradient id={id}>
      <stop stopColor="#ff9811"/><stop offset=".22" stopColor="#fff996"/><stop offset=".57" stopColor="#ffcc28"/>
      <stop offset=".87" stopColor="#ef8102"/><stop offset="1" stopColor="#ffda48"/>
    </linearGradient></defs>
    <path d="M34 24H10Q10 60 44 60M86 24H110Q110 60 76 60" fill="none" stroke="#ffb81b" strokeWidth="8" strokeLinejoin="round"/>
    <path fill={`url(#${id})`} d="M27 14H93Q91 63 67 71V78Q67 88 84 89V98H36V89Q53 88 53 78V71Q29 63 27 14Z"/>
    <rect x="23" y="9" width="74" height="9" rx="4" fill="#ffdf53"/>
    <path d="M60 25l6 12 13 2-10 9 3 13-12-6-12 6 3-13-10-9 13-2z" fill="#fff7b4"/>
    <rect x="28" y="95" width="64" height="18" rx="5" fill="#33276e" stroke="#9980ef" strokeWidth="2"/>
    <rect x="43" y="99" width="34" height="9" rx="2" fill={`url(#${id})`}/>
  </svg>;
}

export function Badge({ earned, title, children }: {
  earned: boolean; title: string; children: React.ReactNode;
}) {
  return <span className={earned ? 'badge earned' : 'badge'}>
    <span>{children}{earned ? <Check size={19}/> : <LockKeyhole size={19}/>}</span>
    {title}<small>{earned ? 'گرفته‌شده' : 'قفل'}</small>
  </span>;
}

const fa = new Intl.NumberFormat('fa-IR');
export function Stars({ count, max = 5 }: { count: number; max?: number }) {
  return <span className="stars" role="img" aria-label={`${fa.format(count)} از ${fa.format(max)} ستاره`}>
    {Array.from({ length: max }, (_, i) =>
      <Star key={i} className={i < count ? 'lit' : ''} fill="currentColor" aria-hidden="true" />)}
  </span>;
}
