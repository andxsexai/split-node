export type DataSource = "mock" | "supabase";

export interface TelegramProfile {
  tgId: number;
  firstName: string;
  username?: string;
  photoUrl?: string;
  isDemo?: boolean;
}

export interface TravelNode {
  id: string;
  tgId: number;
  firstName: string;
  username?: string;
  photoUrl?: string;
  routeCode: string;
  destination: string;
  status: string;
  latitude: number;
  longitude: number;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  distanceMeters?: number;
}

export interface TaxiMission {
  id: string;
  creatorTgId: number;
  creatorName: string;
  creatorUsername?: string;
  creatorPhotoUrl?: string;
  title: string;
  destination: string;
  budgetPerSeat: number;
  seatsNeeded: number;
  routeCode?: string;
  latitude: number;
  longitude: number;
  createdAt: string;
  expiresAt: string;
  distanceMeters?: number;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  authorTgId: number;
  authorName: string;
  authorPhotoUrl?: string;
  text: string;
  createdAt: string;
}

export interface FeedResponse {
  source: DataSource;
  nodes: TravelNode[];
  missions: TaxiMission[];
  roomMembers: TravelNode[];
  roomId: string;
  serverTime: string;
}

export interface CheckInPayload {
  tgId: number;
  firstName: string;
  username?: string;
  photoUrl?: string;
  routeCode: string;
  destination: string;
  status: string;
  latitude: number;
  longitude: number;
}

export interface MissionPayload {
  creatorTgId: number;
  creatorName: string;
  creatorUsername?: string;
  creatorPhotoUrl?: string;
  title: string;
  destination: string;
  budgetPerSeat: number;
  seatsNeeded: number;
  routeCode?: string;
  latitude: number;
  longitude: number;
}

export interface MessagePayload {
  roomId: string;
  authorTgId: number;
  authorName: string;
  authorPhotoUrl?: string;
  text: string;
}
