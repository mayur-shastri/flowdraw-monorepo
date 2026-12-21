import axios, { type AxiosRequestConfig } from "axios";
import { diagramRequestTimeout, getSessionForLoad } from "./diagramLoading";

export async function workspaceApi<T>(path: string, config: AxiosRequestConfig = {}): Promise<T> {
  const { data, error } = await getSessionForLoad();
  if (error || !data.session) throw new Error("Your session has expired. Sign in again.");
  const response = await axios.request<T>({
    ...config, url: `${import.meta.env.VITE_BACKEND_URL}${path}`,
    headers: { Authorization: `Bearer ${data.session.access_token}` },
    timeout: diagramRequestTimeout,
  });
  return response.data;
}

export function workspaceError(error: unknown) {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401) return "Your session has expired. Sign in again.";
    const message = error.response?.data?.error ?? error.response?.data?.message;
    if (typeof message === "string" && (error.response?.status ?? 500) < 500) return message;
    return "Couldn't complete the request. Try again.";
  }
  return "Couldn't complete the request. Check your connection and try again.";
}
