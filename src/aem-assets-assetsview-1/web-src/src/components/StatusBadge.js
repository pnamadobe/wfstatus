import React from 'react';
import { StatusLight } from '@adobe/react-spectrum';

const STATUS_META = {
  approved: { variant: 'positive', label: 'Approved' },
  reviewed: { variant: 'positive', label: 'Reviewed' },
  'approved with changes': { variant: 'notice', label: 'Approved with changes' },
  'needs work': { variant: 'negative', label: 'Needs work' },
  'in review': { variant: 'info', label: 'In review' },
  'pending review': { variant: 'yellow', label: 'Pending review' },
  notified: { variant: 'yellow', label: 'Notified' },
  opened: { variant: 'info', label: 'Opened' },
  'not started': { variant: 'neutral', label: 'Not started' },
  'not required': { variant: 'neutral', label: 'Not required' },
  withdrawn: { variant: 'neutral', label: 'Withdrawn' },
  'no approval': { variant: 'neutral', label: 'No approval' },
  error: { variant: 'negative', label: 'Error' },
};

export function getStatusMeta(status) {
  const key = String(status || '').toLowerCase().trim();
  return STATUS_META[key] || { variant: 'neutral', label: status || 'Unknown' };
}

export default function StatusBadge({ status }) {
  const { variant, label } = getStatusMeta(status);
  return <StatusLight variant={variant}>{label}</StatusLight>;
}
