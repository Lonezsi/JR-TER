// The loose DAW's named projects on the server (DawFilesController): an account keeps them, a guest
// keeps them in the browser instead (web/daw/projects.js). Ids here are the server's numbers; the
// DAW wraps them as "s<number>" so they never clash with a browser project's "l<ms>".
import { get, post, put, del } from "$lib/api";

export interface RemoteFile { id: number; name: string; updated_at: number; text?: string }

export const remoteId = (n: number) => "s" + n;
export const isRemote = (id: string | null | undefined): id is string => !!id && id[0] === "s";
const num = (id: string) => id.slice(1);

export const fileList = () => get<{ files: RemoteFile[] }>("/api/daw/files").then((j) => j.files);
export const fileGet = (id: string) => get<RemoteFile>(`/api/daw/files/${num(id)}`);
export const filePost = (name: string, text: string) => post<RemoteFile>("/api/daw/files", { name, text });
export const filePut = (id: string, patch: { name?: string; text?: string }) => put<RemoteFile>(`/api/daw/files/${num(id)}`, patch);
/** Delete into the bin; answers the bin entry's id. */
export const fileDelete = (id: string) => del<{ grave: number }>(`/api/daw/files/${num(id)}`).then((j) => j.grave);
export const graveRestore = (grave: number) => post(`/api/grave/${grave}/restore`);
export const graveForget = (grave: number) => del(`/api/grave/${grave}`);
