import React from 'react';
import type { ReviewStatus } from '../engine/types';

interface ReviewBadgeProps {
  status: ReviewStatus;
  enabled: boolean;
  label?: string;
}

export const ReviewBadge: React.FC<ReviewBadgeProps> = ({
  status,
  enabled,
  label = 'unreviewed translation',
}) => {
  if (!enabled || status !== 'needs_owner_review') {
    return null;
  }

  return (
    <span
      className="inline-block ml-1.5 align-middle text-[11px] font-medium text-[#9A5B00] bg-[#F5A623]/20 border border-[#F5A623]/50 rounded px-1.5 py-0.5 leading-none whitespace-nowrap"
      title="Draft translation flagged for owner review"
    >
      {label}
    </span>
  );
};
