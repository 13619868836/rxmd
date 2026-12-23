import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  THEME_OPTIONS,
  type MediaPreviewPayload,
  type ThemeId,
} from '../../types/typora';
import {
  copySvgAsPng,
  downloadSvg,
  downloadSvgAsPng,
} from '../../utils/diagramExport';
import { MediaLightbox } from './MediaLightbox';

function resolveSafeFileStem(rawStem?: string, title?: string): string {
  const source = (rawStem || title || '').trim();
  const cleaned = source
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'typora-diagram';
}

function resolveTheme(theme?: ThemeId, isDarkTheme?: boolean): {
  themeId: ThemeId;
  isDark: boolean;
} {
  const matched = theme
    ? THEME_OPTIONS.find((opt) => opt.id === theme)
    : undefined;
  if (matched) {
    return {
      themeId: matched.id,
      isDark: isDarkTheme ?? matched.isDark,
    };
  }
  return {
    themeId: isDarkTheme ? 'night' : 'github',
    isDark: Boolean(isDarkTheme),
  };
}

export const MediaPreviewWindow: React.FC = () => {
  const [payload, setPayload] = useState<MediaPreviewPayload | null>(null);
  const [previewSeq, setPreviewSeq] = useState<number>(0);

  useEffect(() => {
    const api = window.electronAPI;
    const unsubscribe = api?.onMediaPreviewData?.((nextPayload) => {
      if (!nextPayload) return;
      setPayload(nextPayload);
      setPreviewSeq((prev) => prev + 1);
    });
    api?.notifyMediaPreviewReady?.();
    return () => {
      unsubscribe?.();
    };
  }, []);

  const resolvedTheme = useMemo(
    () => resolveTheme(payload?.theme, payload?.isDarkTheme),
    [payload?.isDarkTheme, payload?.theme]
  );

  useEffect(() => {
    if (!payload) return;
    document.documentElement.setAttribute('data-theme', resolvedTheme.themeId);
    const fallbackTitle =
      payload.kind === 'image'
        ? payload.alt?.trim() ||
          payload.rawSrc?.trim() ||
          (payload.languageCode === 'en-US' ? 'Image Preview' : '图片预览')
        : payload.languageCode === 'en-US'
          ? 'Diagram Preview'
          : '图表预览';
    document.title = payload.title?.trim() || fallbackTitle;
  }, [payload, resolvedTheme.themeId]);

  const handleClose = useCallback(() => {
    window.close();
  }, []);

  const exportFileStem = useMemo(
    () =>
      payload?.kind === 'svg'
        ? resolveSafeFileStem(payload.fileStem, payload.title)
        : 'typora-diagram',
    [payload]
  );

  const exportBg = resolvedTheme.isDark ? '#1e222a' : '#ffffff';

  const handleCopyPng = useCallback(async () => {
    if (payload?.kind !== 'svg') return false;
    const res = await copySvgAsPng(payload.svgMarkup, {
      scale: 2,
      backgroundColor: exportBg,
    });
    return res.ok;
  }, [exportBg, payload]);

  const handleExportSvg = useCallback(() => {
    if (payload?.kind !== 'svg') return;
    downloadSvg(payload.svgMarkup, `${exportFileStem}.svg`);
  }, [exportFileStem, payload]);

  const handleExportPng = useCallback(async () => {
    if (payload?.kind !== 'svg') return;
    try {
      await downloadSvgAsPng(payload.svgMarkup, `${exportFileStem}.png`, {
        scale: 2,
        backgroundColor: exportBg,
      });
    } catch {
      downloadSvg(payload.svgMarkup, `${exportFileStem}.svg`);
    }
  }, [exportBg, exportFileStem, payload]);

  if (!payload) {
    return (
      <div
        className="media-preview-window-empty"
        data-testid="media-preview-window-empty"
      />
    );
  }

  if (payload.kind === 'svg') {
    return (
      <MediaLightbox
        key={previewSeq}
        standalone
        isOpen
        kind="svg"
        svgMarkup={payload.svgMarkup}
        title={payload.title}
        fileStem={payload.fileStem}
        languageCode={payload.languageCode ?? 'zh-CN'}
        isDarkTheme={resolvedTheme.isDark}
        onCopyPng={handleCopyPng}
        onExportSvg={handleExportSvg}
        onExportPng={handleExportPng}
        onClose={handleClose}
      />
    );
  }

  return (
    <MediaLightbox
      key={previewSeq}
      standalone
      isOpen
      kind="image"
      src={payload.src}
      alt={payload.alt}
      rawSrc={payload.rawSrc}
      title={payload.title}
      languageCode={payload.languageCode ?? 'zh-CN'}
      isDarkTheme={resolvedTheme.isDark}
      onClose={handleClose}
    />
  );
};
