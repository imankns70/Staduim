import type { View } from '../api/contracts';

interface BottomNavProps {
  currentView: View;
  onHome: () => void;
  onInvites: () => void;
  onLeaderboard: () => void;
  onProfile: () => void;
  onAdmin: () => void;
  pending: boolean;
  isAdmin: boolean;
}

export function BottomNav({
  currentView, onHome, onInvites, onLeaderboard, onProfile, onAdmin, pending, isAdmin,
}: BottomNavProps) {
  const active = ['daily', 'contest', 'result', 'predictions'].includes(currentView) ? 'home' : currentView;
  const items = [
    { view: 'home', title: 'خانه', action: onHome },
    { view: 'invites', title: 'دعوت دوستان', action: onInvites },
    { view: 'leaderboard', title: 'جدول قهرمانی', action: onLeaderboard },
    { view: 'profile', title: 'پروفایل', action: onProfile },
    ...(isAdmin ? [{ view: 'admin', title: 'پنل مدیریت', action: onAdmin }] : []),
  ];

  return (
    <nav className="bottom-nav" aria-label="منوی اصلی">
      {items.map(item => (
        <button
          key={item.view}
          type="button"
          aria-current={active === item.view ? 'page' : undefined}
          onClick={item.action}
          disabled={pending}
        >
          {item.title}
        </button>
      ))}
    </nav>
  );
}
