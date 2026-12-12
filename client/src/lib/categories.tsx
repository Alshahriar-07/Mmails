import {
  AtSign,
  Github,
  Inbox,
  Megaphone,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { Category, UpdateKind } from './api';

export interface CategoryMeta {
  id: Category;
  label: string;
  icon: LucideIcon;
  description: string;
}

export const CATEGORY_META: Record<Category, CategoryMeta> = {
  inbox: {
    id: 'inbox',
    label: 'Inbox',
    icon: Inbox,
    description: 'Personal and business conversations.',
  },
  auth: {
    id: 'auth',
    label: 'Auth',
    icon: ShieldCheck,
    description: 'Verification codes, sign-in alerts and password resets.',
  },
  channels: {
    id: 'channels',
    label: 'Channels',
    icon: Megaphone,
    description: 'Newsletters and product or company updates.',
  },
  github: {
    id: 'github',
    label: 'GitHub',
    icon: Github,
    description: 'GitHub notifications that are not security related.',
  },
  others: {
    id: 'others',
    label: 'Others',
    icon: AtSign,
    description: 'Everything else, including social and promotional mail.',
  },
};

export const CATEGORY_ORDER: Category[] = ['inbox', 'auth', 'channels', 'github', 'others'];

export const UPDATE_META: Record<UpdateKind, { label: string; description: string }> = {
  social: { label: 'Social', description: 'Social network activity and mentions.' },
  promotions: { label: 'Promotions', description: 'Offers, product news and promotions.' },
  newsletters: { label: 'Newsletters', description: 'Editorial newsletters and digests.' },
};

export function categoryLabel(category: Category): string {
  return CATEGORY_META[category]?.label ?? 'Others';
}
