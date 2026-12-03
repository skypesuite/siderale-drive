// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Public API of the Siderale Drive mount subsystem.
 *
 * The Electron main process (src/main/index.ts) and the IPC bridge only need
 * the `MountManager` class plus the WinFsp helpers exported here; see
 * docs/mount-architecture.md for the wiring example.
 */
export * from './provider';
export * from './common';
export * from './webdav-server';
export * from './rclone';
export * from './winfsp';
export * from './mount-manager';
