// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import './globals.css';

export const metadata: Metadata = {
  title: 'PT',
  description: 'A hosted, multi-user knowledge layer',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
