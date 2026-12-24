import { House, Crosshair, Trophy, UserRound, UsersRound, Settings } from 'lucide-react';
import type { View } from '../api/contracts';

interface BottomNavProps {
  currentView: View;
  onHome: () => void;
  onPredictions: () => void;
  onInvites: () => void;
  onLeaderboard: () => void;
  onProfile: () => void;
  onAdmin: () => void;
  pending: boolean;
  isAdmin: boolean;
}

export function BottomNav({
  currentView, onHome, onPredictions, onInvites, onLeaderboard, onProfile, onAdmin, pending, isAdmin,
}: BottomNavProps) {
  const active = ['daily', 'contest', 'result'].includes(currentView) ? 'home' : currentView;
  const items = [
    { view: 'home', title: 'خانه', action: onHome, icon: House },
    { view: 'predictions', title: 'پیش‌بینی', action: onPredictions, icon: Crosshair },
    { view: 'leaderboard', title: 'قهرمانی', action: onLeaderboard, icon: Trophy },
    { view: 'invites', title: 'دعوت', action: onInvites, icon: UsersRound },
    { view: 'profile', title: 'پروفایل', action: onProfile, icon: UserRound },
    ...(isAdmin ? [{ view: 'admin', title: 'مدیریت', action: onAdmin, icon: Settings }] : []),
  ];

  return (
    <nav className="bottom-nav" aria-label="منوی اصلی">
      {items.map(({view, title, action, icon: Icon}) => (
        <button key={view} aria-current={active === view ? 'page' : undefined}
          onClick={action} disabled={pending}>
          <Icon size={22} />{title}
        </button>
      ))}
    </nav>
  );
}
