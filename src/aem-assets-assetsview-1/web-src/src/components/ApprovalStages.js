import React from 'react';
import {
  Badge,
  Divider,
  Flex,
  Heading,
  Text,
  View,
  Well,
} from '@adobe/react-spectrum';
import StatusBadge from './StatusBadge';
import { formatDateOnly, formatDateTime } from '../utils/dates';

function StageCard({ stage, index }) {
  return (
    <Well margin={0} UNSAFE_style={{ padding: '10px 12px' }}>
      <Flex direction="column" gap="size-100">
        <Flex alignItems="center" justifyContent="space-between" wrap gap="size-75">
          <Flex alignItems="center" gap="size-75">
            <Text UNSAFE_style={{ fontWeight: 600 }}>
              {index + 1}. {stage.name}
            </Text>
            {stage.isActive && <Badge variant="info">Active</Badge>}
            {stage.isLocked && <Badge variant="neutral">Locked</Badge>}
          </Flex>
          <StatusBadge status={stage.status} />
        </Flex>

        {stage.deadlineDate && (
          <Text UNSAFE_style={{ fontSize: 12, opacity: 0.8 }}>
            Due {formatDateOnly(stage.deadlineDate)}
          </Text>
        )}

        {stage.participants && stage.participants.length > 0 ? (
          <Flex direction="column" gap="size-75">
            <Divider size="S" />
            {stage.participants.map((p) => (
              <Flex
                key={`${stage.id}-${p.id}`}
                alignItems="center"
                justifyContent="space-between"
                gap="size-100"
                wrap
              >
                <Flex direction="column">
                  <Text UNSAFE_style={{ fontSize: 13 }}>{p.name}</Text>
                  <Text UNSAFE_style={{ fontSize: 11, opacity: 0.7 }}>
                    {p.role === 'reviewer' ? 'Reviewer' : 'Approver'}
                    {p.decisionDate ? ` · ${formatDateTime(p.decisionDate)}` : ''}
                  </Text>
                </Flex>
                <StatusBadge status={p.decision || p.status} />
              </Flex>
            ))}
          </Flex>
        ) : (
          <Text UNSAFE_style={{ fontSize: 12, opacity: 0.7 }}>
            No participants listed.
          </Text>
        )}
      </Flex>
    </Well>
  );
}

export default function ApprovalStages({ approvals = [] }) {
  if (approvals.length === 0) {
    return (
      <Well margin={0}>
        <Text>No active or completed approval workflows on this document.</Text>
      </Well>
    );
  }

  return (
    <Flex direction="column" gap="size-200">
      {approvals.map((appr, idx) => (
        <View key={`${appr.model}-${appr.versionId || idx}`}>
          <Flex direction="column" gap="size-100">
            <Flex alignItems="center" justifyContent="space-between" wrap gap="size-75">
              <Flex alignItems="center" gap="size-75">
                <Heading level={4} margin={0}>
                  {appr.modelLabel}
                </Heading>
                {appr.versionNumber && (
                  <Badge variant="neutral">v{appr.versionNumber}</Badge>
                )}
              </Flex>
              <StatusBadge status={appr.status} />
            </Flex>

            {appr.workItemName && (
              <Text UNSAFE_style={{ fontSize: 12, opacity: 0.8 }}>
                {appr.workItemType}: {appr.workItemName}
              </Text>
            )}

            {appr.paths && appr.paths.length > 0 ? (
              <Flex direction="column" gap="size-150">
                {appr.paths.map((path) => (
                  <Flex key={path.id} direction="column" gap="size-75">
                    <Flex alignItems="center" justifyContent="space-between">
                      <Text UNSAFE_style={{ fontWeight: 600, fontSize: 12 }}>
                        Path: {path.name}
                      </Text>
                      <StatusBadge status={path.status} />
                    </Flex>
                    {(path.stages || []).map((st, sIdx) => (
                      <StageCard key={st.id} stage={st} index={sIdx} />
                    ))}
                  </Flex>
                ))}
              </Flex>
            ) : (
              <Flex direction="column" gap="size-100">
                {(appr.stages || []).map((st, sIdx) => (
                  <StageCard key={st.id} stage={st} index={sIdx} />
                ))}
              </Flex>
            )}
          </Flex>
        </View>
      ))}
    </Flex>
  );
}
