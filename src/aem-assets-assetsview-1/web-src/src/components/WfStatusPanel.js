import React, { useCallback, useEffect, useRef, useState } from 'react';
import { attach } from '@adobe/uix-guest';
import {
  ActionButton,
  Divider,
  Flex,
  Heading,
  IllustratedMessage,
  Item,
  Link,
  Picker,
  ProgressCircle,
  Provider,
  Text,
  View,
  Well,
  defaultTheme,
} from '@adobe/react-spectrum';
import Refresh from '@spectrum-icons/workflow/Refresh';
import LinkOut from '@spectrum-icons/workflow/LinkOut';
import Alert from '@spectrum-icons/workflow/Alert';
import { extensionId } from './Constants';
import { fetchWorkfrontStatus } from '../utils/api';
import { formatDateOnly, formatDateTime } from '../utils/dates';
import StatusBadge from './StatusBadge';
import ApprovalStages from './ApprovalStages';
import HistoryTimeline from './HistoryTimeline';
import ContextCard from './ContextCard';
import { workfrontLogo } from '../assets/workfrontLogo';

export default function WfStatusPanel() {
  const [colorScheme, setColorScheme] = useState('light');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [selectedDocId, setSelectedDocId] = useState(null);
  const connectionRef = useRef(null);

  const loadStatus = useCallback(async (existingConn) => {
    setLoading(true);
    setError(null);
    try {
      const conn = existingConn || connectionRef.current || (await attach({ id: extensionId }));
      connectionRef.current = conn;

      const [themeInfo, resourceInfo, imsInfo, apiKey, aemHost] = await Promise.all([
        conn.host.theme?.getThemeInfo?.().catch(() => ({ colorScheme: 'light' })),
        conn.host.details?.getCurrentResourceInfo?.(),
        conn.host.auth?.getIMSInfo?.(),
        conn.host.auth?.getApiKey?.().catch(() => ''),
        conn.host.discovery?.getAemHost?.().catch(() => ''),
      ]);

      if (themeInfo?.colorScheme) {
        setColorScheme(themeInfo.colorScheme);
      }

      const data = await fetchWorkfrontStatus({
        assetId: resourceInfo?.id || '',
        assetPath: resourceInfo?.path || '',
        aemHost: aemHost || '',
        imsToken: imsInfo?.accessToken || '',
        imsOrg: imsInfo?.imsOrg || '',
        apiKey: apiKey || '',
      });

      setResult(data);
      if (data?.links?.length > 0) {
        setSelectedDocId((prev) =>
          prev && data.links.some((l) => l.documentId === prev)
            ? prev
            : data.links[0].documentId
        );
      } else {
        setSelectedDocId(null);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load Workfront approval status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    const onFocus = () => loadStatus();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadStatus]);

  const activeLink =
    result?.links?.find((l) => l.documentId === selectedDocId) ||
    result?.links?.[0] ||
    null;

  return (
    <Provider theme={defaultTheme} colorScheme={colorScheme} minHeight="100vh">
      <View backgroundColor="gray-50" minHeight="100vh" padding="size-200">
        <Flex direction="column" gap="size-200">
          {loading && !result && (
            <Flex
              direction="column"
              alignItems="center"
              justifyContent="center"
              gap="size-150"
              marginTop="size-400"
            >
              <ProgressCircle aria-label="Loading Workfront approval status" isIndeterminate />
              <Text>Checking Workfront…</Text>
            </Flex>
          )}

          {error && (
            <Well margin={0}>
              <Flex direction="column" gap="size-100">
                <Flex alignItems="center" justifyContent="space-between" gap="size-75">
                  <Flex alignItems="center" gap="size-75">
                    <Alert color="negative" size="S" />
                    <Text UNSAFE_style={{ fontWeight: 600 }}>Could not load status</Text>
                  </Flex>
                  <ActionButton
                    isQuiet
                    aria-label="Refresh Workfront status"
                    isDisabled={loading}
                    onPress={() => loadStatus()}
                  >
                    <Refresh />
                  </ActionButton>
                </Flex>
                <Text UNSAFE_style={{ fontSize: 12 }}>{error}</Text>
              </Flex>
            </Well>
          )}

          {!loading && !error && result && !result.linked && (
            <Flex direction="column" gap="size-100">
              <Flex justifyContent="end">
                <ActionButton
                  isQuiet
                  aria-label="Refresh Workfront status"
                  isDisabled={loading}
                  onPress={() => loadStatus()}
                >
                  <Refresh />
                </ActionButton>
              </Flex>
              <IllustratedMessage>
                <Heading>Not linked in Workfront</Heading>
                <Text>
                  No Workfront document references this asset.
                  {result.aemHint?.projectName
                    ? ` (AEM metadata mentions project "${result.aemHint.projectName}", but no matching document was found.)`
                    : ''}
                </Text>
              </IllustratedMessage>
            </Flex>
          )}

          {activeLink && (
            <>
              {/* Multi-link selector */}
              {result.links.length > 1 && (
                <Picker
                  label="Workfront Document"
                  width="100%"
                  selectedKey={activeLink.documentId}
                  onSelectionChange={(key) => setSelectedDocId(String(key))}
                >
                  {result.links.map((l) => (
                    <Item key={l.documentId}>
                      {`${l.name}${l.project?.name ? ` — ${l.project.name}` : ''}`}
                    </Item>
                  ))}
                </Picker>
              )}

              {/* Summary card */}
              <Well margin={0} UNSAFE_style={{ padding: '12px' }}>
                <Flex direction="column" gap="size-100">
                  <Flex alignItems="center" justifyContent="space-between" wrap gap="size-75">
                    <Flex alignItems="center" gap="size-100">
                      <img
                        src={workfrontLogo}
                        alt="Adobe Workfront"
                        width={20}
                        height={20}
                        style={{ display: 'block', objectFit: 'contain', flexShrink: 0 }}
                      />
                      <StatusBadge status={activeLink.overallStatus} />
                    </Flex>
                    <Flex alignItems="center" gap="size-50">
                      {activeLink.url && (
                        <Link>
                          <a
                            href={activeLink.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 12,
                            }}
                          >
                            Open in Workfront <LinkOut size="XS" />
                          </a>
                        </Link>
                      )}
                      <ActionButton
                        isQuiet
                        aria-label="Refresh Workfront status"
                        isDisabled={loading}
                        onPress={() => loadStatus()}
                      >
                        <Refresh />
                      </ActionButton>
                    </Flex>
                  </Flex>
                  <Text UNSAFE_style={{ fontSize: 13, fontWeight: 600 }}>
                    {activeLink.name} (v{activeLink.currentVersionNumber})
                  </Text>
                  {activeLink.deadlineDate && (
                    <Text UNSAFE_style={{ fontSize: 12, opacity: 0.8 }}>
                      Deadline: {formatDateOnly(activeLink.deadlineDate)}
                    </Text>
                  )}
                </Flex>
              </Well>

              {/* Warnings */}
              {result.warnings && result.warnings.length > 0 && (
                <Well margin={0} UNSAFE_style={{ padding: '8px 12px' }}>
                  <Flex direction="column" gap="size-50">
                    {result.warnings.map((w, i) => (
                      <Text key={i} UNSAFE_style={{ fontSize: 11, opacity: 0.85 }}>
                        Note: {w}
                      </Text>
                    ))}
                  </Flex>
                </Well>
              )}

              <Divider size="S" />
              <ApprovalStages approvals={activeLink.approvals} />

              <Divider size="S" />
              <HistoryTimeline
                history={activeLink.history}
                versions={activeLink.versions}
              />

              <Divider size="S" />
              <ContextCard link={activeLink} />

              {result.fetchedAt && (
                <Text UNSAFE_style={{ fontSize: 11, opacity: 0.6, textAlign: 'right' }}>
                  Updated {formatDateTime(result.fetchedAt)}
                </Text>
              )}
            </>
          )}
        </Flex>
      </View>
    </Provider>
  );
}
