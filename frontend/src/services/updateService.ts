import * as Updates from "expo-updates";

export interface UpdateCheckResult {
  supported: boolean;
  isAvailable: boolean;
  error?: string;
}

export async function checkForOtaUpdate(): Promise<UpdateCheckResult> {
  if (__DEV__ || !Updates.isEnabled) {
    return { supported: false, isAvailable: false };
  }
  try {
    const result = await Updates.checkForUpdateAsync();
    return { supported: true, isAvailable: result.isAvailable };
  } catch (err) {
    return {
      supported: true,
      isAvailable: false,
      error: err instanceof Error ? err.message : "Could not check for updates.",
    };
  }
}

export async function downloadAndApplyOtaUpdate(): Promise<void> {
  await Updates.fetchUpdateAsync();
  await Updates.reloadAsync();
}
