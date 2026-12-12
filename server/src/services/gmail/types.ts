export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailBody {
  attachmentId?: string;
  size?: number;
  data?: string;
}

export interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: GmailBody;
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  historyId?: string;
  internalDate?: string;
  payload?: GmailPart;
  sizeEstimate?: number;
  raw?: string;
}

export interface GmailHistoryMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
}

export interface GmailHistory {
  historyId?: string;
  nextPageToken?: string;
  history?: Array<{
    id?: string;
    messages?: GmailHistoryMessage[];
    messagesAdded?: Array<{ message?: GmailHistoryMessage }>;
    messagesDeleted?: Array<{ message?: GmailHistoryMessage }>;
    labelsAdded?: Array<{ message?: GmailHistoryMessage; labelIds?: string[] }>;
    labelsRemoved?: Array<{ message?: GmailHistoryMessage; labelIds?: string[] }>;
  }>;
}

export interface GmailMessageList {
  messages?: Array<{ id: string; threadId: string }>;
  nextPageToken?: string;
  resultSizeEstimate?: number;
}

export interface GmailProfile {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
  historyId: string;
}

export interface GmailThread {
  id: string;
  historyId?: string;
  messages?: GmailMessage[];
}
