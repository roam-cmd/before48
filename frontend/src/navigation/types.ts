import type { ItemResponse } from "../types/api";

export type RootStackParamList = {
  Home: undefined;
  ItemDetail: { itemId: string; initialItem?: ItemResponse };
  Settings: undefined;
};
