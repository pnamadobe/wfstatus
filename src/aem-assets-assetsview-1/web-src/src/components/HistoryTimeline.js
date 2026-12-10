import React from 'react';
import {
  Badge,
  Flex,
  Heading,
  Text,
  View,
  Well,
} from '@adobe/react-spectrum';
import { formatDateTime } from '../utils/dates';

export default function HistoryTimeline({ history = [], versions = [] }) {
  return (
    <Flex direction="column" gap="size-150">
      <Flex alignItems="center" justifyContent="space-between">
        <Heading level={4} margin={0}>
          Approval &amp; Version History
        </Heading>
        {versions.length > 0 && (
          <Badge variant="neutral">
            {versions.length} {versions.length === 1 ? 'version' : 'versions'}
          </Badge>
        )}
      </Flex>

      {history.length === 0 ? (
        <Well margin={0}>
          <Text UNSAFE_style={{ fontSize: 12, opacity: 0.75 }}>
            No history events recorded yet.
          </Text>
        </Well>
      ) : (
        <Well margin={0} UNSAFE_style={{ padding: '10px 12px' }}>
          <Flex direction="column" gap="size-125">
            {history.map((item, i) => (
              <View
                key={`${item.ts}-${i}`}
                UNSAFE_style={{
                  borderLeft: '2px solid var(--spectrum-global-color-gray-400)',
                  paddingLeft: 10,
                }}
              >
                <Flex direction="column" gap="size-25">
                  <Text UNSAFE_style={{ fontSize: 13, fontWeight: 500 }}>
                    {item.event}
                  </Text>
                  <Text UNSAFE_style={{ fontSize: 11, opacity: 0.7 }}>
                    {formatDateTime(item.ts)}
                    {item.stage ? ` · ${item.stage}` : ''}
                    {item.version ? ` · v${item.version}` : ''}
                  </Text>
                </Flex>
              </View>
            ))}
          </Flex>
        </Well>
      )}
    </Flex>
  );
}
