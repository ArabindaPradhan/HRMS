import { useEffect, useState } from 'react';

const MIN_PAGE_SIZE = 8;
const MAX_PAGE_SIZE = 100;
const LIST_HEIGHT_RESERVE = 330;

function getAutomaticPageSize(viewportHeight, rowHeight, headerHeight, minPageSize) {
  const listHeight = Math.max(300, viewportHeight - LIST_HEIGHT_RESERVE);
  const rowsThatFit = Math.floor((listHeight - headerHeight) / rowHeight);
  return Math.min(MAX_PAGE_SIZE, Math.max(minPageSize, rowsThatFit));
}

export default function useResponsivePageSize({ rowHeight = 48, headerHeight = 44, minPageSize = MIN_PAGE_SIZE } = {}) {
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window === 'undefined' ? 768 : window.innerHeight,
  );
  const [manualLimit, setManualLimit] = useState(null);

  useEffect(() => {
    let resizeTimeout;
    const updateViewportHeight = () => {
      window.clearTimeout(resizeTimeout);
      resizeTimeout = window.setTimeout(() => setViewportHeight(window.innerHeight), 120);
    };
    window.addEventListener('resize', updateViewportHeight);
    return () => {
      window.clearTimeout(resizeTimeout);
      window.removeEventListener('resize', updateViewportHeight);
    };
  }, []);

  const automaticLimit = getAutomaticPageSize(viewportHeight, rowHeight, headerHeight, minPageSize);
  const limit = manualLimit ?? automaticLimit;
  const updateLimit = (nextLimit) => {
    setManualLimit(nextLimit === 'auto' ? null : Number(nextLimit));
  };

  return [limit, updateLimit, manualLimit === null];
}
