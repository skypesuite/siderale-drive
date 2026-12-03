// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import type { DriveStatus, MountSetupResult } from '../../shared/types';

/**
 * The drive-mount controller (WebDAV + rclone + WinFsp) is implemented in
 * src/main/mount. This interface keeps the backend independent from it and
 * allows the app to run (and tests to pass) on machines without WinFsp.
 */
export interface MountController {
  init(): Promise<void>;
  status(): DriveStatus;
  mount(letter: string): Promise<DriveStatus>;
  unmount(): Promise<DriveStatus>;
  installDriver(): Promise<MountSetupResult>;
  driverInfo(): { installed: boolean; version: string | null; rcloneVersion: string | null };
  onStatusChange?(listener: (status: DriveStatus) => void): () => void;
  dispose(): Promise<void>;
}
