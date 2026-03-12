export type AIService = 'chat' | 'image';

export interface Message {
  id: string;
  role: 'user' | 'model';
  content: string;
  timestamp: number;
  groundingMetadata?: any;
  attachments?: {
    name: string;
    type: string;
    data: string; // base64
  }[];
  generatedMedia?: {
    type: 'image' | 'video';
    url?: string;
    operation?: any;
    status?: string;
  };
}

export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  updatedAt: number;
}

export type ImageStyle = 'realistic' | 'cartoon' | 'abstract' | 'anime' | 'impressionist' | 'none';

export interface ImageGenerationParams {
  prompt: string;
  style: ImageStyle;
  referenceImage?: string; // base64
}
