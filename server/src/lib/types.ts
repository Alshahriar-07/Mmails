export const CATEGORIES = ['inbox', 'auth', 'channels', 'github', 'others'] as const;
export type Category = (typeof CATEGORIES)[number];

export const UPDATE_KINDS = ['social', 'promotions', 'newsletters'] as const;
export type UpdateKind = (typeof UPDATE_KINDS)[number];

export const CATEGORY_SOURCES = ['default', 'rule', 'manual', 'auth_detection'] as const;
export type CategorySource = (typeof CATEGORY_SOURCES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  inbox: 'Inbox',
  auth: 'Auth',
  channels: 'Channels',
  github: 'GitHub',
  others: 'Others',
};

export const DEFAULT_CATEGORY_ORDER: Category[] = ['inbox', 'auth', 'channels', 'github', 'others'];

export const RULE_CONDITION_TYPES = ['sender', 'domain', 'subject', 'gmail_label'] as const;
export type RuleConditionType = (typeof RULE_CONDITION_TYPES)[number];

export interface RuleRow {
  id: string;
  name: string;
  enabled: boolean;
  position: number;
  conditionType: RuleConditionType;
  conditionValue: string;
  targetCategory: Category;
}

export interface AttachmentMeta {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  inline: boolean;
  contentId?: string | null;
}

export interface MessageMetadata {
  gmailMessageId: string;
  gmailThreadId: string;
  fromName: string | null;
  fromEmail: string | null;
  toEmails: string[];
  ccEmails: string[];
  subject: string | null;
  snippet: string | null;
  internalDate: Date;
  labelIds: string[];
  isUnread: boolean;
  isStarred: boolean;
  hasAttachments: boolean;
  attachments: AttachmentMeta[];
  headers: Record<string, string>;
  sizeEstimate: number;
}

export interface ParsedEmailContent {
  html: string | null;
  text: string | null;
  attachments: AttachmentMeta[];
}

export function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

export function isUpdateKind(value: unknown): value is UpdateKind {
  return typeof value === 'string' && (UPDATE_KINDS as readonly string[]).includes(value);
}
