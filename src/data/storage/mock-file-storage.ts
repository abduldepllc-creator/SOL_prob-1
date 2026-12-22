import { randomBytes } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, unlink } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

import { isStoragePath } from "@/domain/files/types";

import { FileStorageError, type FileStorage } from "./file-storage";

/**
 * Development storage for the mock adapter.
 *  - "file":   gitignored folder (default .data/uploads), one sub-folder per user
 *  - "memory": a Map; files are lost on restart, like the in-memory database
 *
 * Paths are validated against the strict "<uuid>/<uuid>.<ext>" format, so a
 * path can never escape the root folder.
 */
export function createMockFileStorage(options: { mode: "file" | "memory"; root: string }): FileStorage {
  const memory = new Map<string, Uint8Array>();
  const root = resolve(options.root);

  function location(path: string): string {
    if (!isStoragePath(path)) throw new FileStorageError("Invalid storage path.");
    const full = resolve(root, ...path.split("/"));
    if (!full.startsWith(root + sep)) throw new FileStorageError("Invalid storage path.");
    return full;
  }

  if (options.mode === "memory") {
    return {
      async put(path, bytes) {
        location(path);
        memory.set(path, new Uint8Array(bytes));
      },
      async get(path) {
        location(path);
        const bytes = memory.get(path);
        return bytes ? new Uint8Array(bytes) : null;
      },
      async delete(path) {
        location(path);
        memory.delete(path);
      },
      async list() {
        return [...memory.keys()];
      },
    };
  }

  return {
    async put(path, bytes) {
      const target = location(path);
      const dir = join(root, path.split("/")[0]);
      const temp = `${target}.${randomBytes(4).toString("hex")}.tmp`;
      try {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        const handle = await open(temp, "wx", 0o600);
        try {
          await handle.writeFile(bytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temp, target);
      } catch (error) {
        await unlink(temp).catch(() => undefined);
        throw new FileStorageError("Could not store the file.", { cause: error });
      }
    },
    async get(path) {
      try {
        return new Uint8Array(await readFile(location(path)));
      } catch (error) {
        if ((error as { code?: string }).code === "ENOENT") return null;
        throw error;
      }
    },
    async delete(path) {
      await unlink(location(path)).catch((error: { code?: string }) => {
        if (error.code !== "ENOENT") throw error;
      });
    },
    async list() {
      const paths: string[] = [];
      let users: string[];
      try {
        users = await readdir(root);
      } catch (error) {
        if ((error as { code?: string }).code === "ENOENT") return [];
        throw error;
      }
      for (const user of users) {
        const files = await readdir(join(root, user)).catch(() => [] as string[]);
        for (const file of files) {
          const path = `${user}/${file}`;
          if (isStoragePath(path)) paths.push(path);
        }
      }
      return paths;
    },
  };
}
