/**
 * Preload script: runs in an isolated, sandboxed context and exposes a small, typed API to the
 * renderer as `window.cfdrop`. The renderer never gets direct access to Node.js or Electron.
 */

import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { IpcRendererEvent } from "electron";
import type { StagedUploadFile } from "../../shared/adapter.ts";
import type { ProgressEvent } from "../../shared/types.ts";
import { IPC_CHANNELS } from "./ipc-contract.ts";
import type { DesktopBridge, RpcResponse, ShareJob } from "./ipc-contract.ts";

const bridge: DesktopBridge = {
  async invoke(method, ...args) {
    const response = (await ipcRenderer.invoke(IPC_CHANNELS.invoke, method, args)) as RpcResponse;
    if (!response.ok) {
      throw new Error(response.error);
    }
    return response.data as never;
  },

  onProgress(listener) {
    const handler = (_event: IpcRendererEvent, taskId: string, progress: ProgressEvent) =>
      listener(taskId, progress);
    ipcRenderer.on(IPC_CHANNELS.progress, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.progress, handler);
    };
  },

  onFilesOpened(listener) {
    const handler = (_event: IpcRendererEvent, files: StagedUploadFile[]) => listener(files);
    ipcRenderer.on(IPC_CHANNELS.filesOpened, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.filesOpened, handler);
    };
  },

  onShareJobs(listener) {
    const handler = (_event: IpcRendererEvent, jobs: ShareJob[]) => listener(jobs);
    ipcRenderer.on(IPC_CHANNELS.shareJobs, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.shareJobs, handler);
    };
  },

  getPathForFile(file) {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },
};

contextBridge.exposeInMainWorld("cfdrop", bridge);
