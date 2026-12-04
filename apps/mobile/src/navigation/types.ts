import type { ItemResponse, ItemType } from "../types/api";

export type RootStackParamList = {
  Intro: undefined;
  Home: undefined;
  ItemDetail: {
    itemId?: string;
    initialItem?: ItemResponse;
    initialDateKey?: string;
    initialItemType?: ItemType;
  };
  Settings: undefined;
};
