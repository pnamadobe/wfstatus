const test = require('node:test');
const assert = require('node:assert/strict');

const { main } = require('../actions/wf-status/index');
const { clearS2SCache } = require('../actions/lib/auth');
const {
  validateAemHost,
  validateWfHost,
  parseAssetIdentity,
  safeErrorMessage,
} = require('../actions/lib/security');
const { buildExternalStorageId } = require('../actions/lib/linkage');

function mockJsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

test('security: validates AEM and Workfront hosts and redacts Bearer tokens', () => {
  assert.equal(
    validateAemHost('https://author-p59602-e520244.adobeaemcloud.com/'),
    'https://author-p59602-e520244.adobeaemcloud.com'
  );
  assert.throws(() => validateAemHost('https://evil.example.com'), /Invalid AEM author host/);
  assert.equal(
    validateWfHost('https://peternam-06022501.testdrive.workfront.com/'),
    'https://peternam-06022501.testdrive.workfront.com'
  );
  assert.throws(() => validateWfHost('https://evil.example.com'), /Workfront host/);

  const parsed = parseAssetIdentity(
    'urn:aaid:aem:2bb4fb1c-310a-47c2-82ab-d3a1b579d075',
    '/content/dam/workfront/man-with-thermostat.jpg'
  );
  assert.equal(parsed.uuid, '2bb4fb1c-310a-47c2-82ab-d3a1b579d075');
  assert.equal(parsed.canonicalId, 'urn:aaid:aem:2bb4fb1c-310a-47c2-82ab-d3a1b579d075');
  assert.equal(parsed.fileName, 'man-with-thermostat.jpg');

  assert.equal(
    buildExternalStorageId('https://author-p59602-e520244.adobeaemcloud.com', parsed.canonicalId),
    'urn:workfront:documents:aem:author-p59602-e520244.adobeaemcloud.com:urn%3Aaaid%3Aaem%3A2bb4fb1c-310a-47c2-82ab-d3a1b579d075'
  );

  assert.equal(
    safeErrorMessage(new Error('Failed with Bearer eyJhbGciOi.abc.def')),
    'Failed with Bearer <redacted>'
  );
});

test('wf-status: rejects mismatched IMS Org with 403', async () => {
  const res = await main({
    __ow_headers: {
      authorization: 'Bearer tok-123',
      'x-gw-ims-org-id': 'WRONG@AdobeOrg',
    },
    EXPECTED_IMS_ORG: '4A603BC061E191130A495FEF@AdobeOrg',
    WF_HOST: 'https://peternam-06022501.testdrive.workfront.com',
    AEM_HOST: 'https://author-p59602-e520244.adobeaemcloud.com',
    assetId: 'urn:aaid:aem:2bb4fb1c-310a-47c2-82ab-d3a1b579d075',
  });
  assert.equal(res.statusCode, 403);
});

test('wf-status: aggregates all 4 approval models, multi-link, and history timeline', async () => {
  clearS2SCache();

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('/docv/search?externalStorageID=urn%3Aworkfront')) {
      return mockJsonResponse(200, {
        data: [
          {
            ID: 'docv-1',
            fileName: 'hero-banner.jpg',
            version: '2',
            entryDate: '2026-12-01T10:00:00:000+0000',
            enteredBy: { ID: 'u1', name: 'Peter Nam' },
            proofID: 'prf-1',
            proofStatus: 'success',
            proofDecision: 'Approved with changes',
            proofStatusDate: '2026-12-02T12:00:00:000+0000',
            proofedByUserID: '11111111111111111111111111111111',
            document: {
              ID: 'doc-1',
              name: 'hero-banner.jpg',
              description: 'Q4 Hero Banner',
              currentVersionID: 'docv-1',
              project: {
                ID: 'proj-1',
                name: 'Q4 Launch',
                status: 'CUR',
                owner: { name: 'Peter Nam' },
                program: { name: 'Seasonal' },
                portfolio: { name: 'Global Marketing' },
                plannedCompletionDate: '2026-12-31T00:00:00:000+0000',
              },
              task: {
                ID: 'task-1',
                name: 'Creative Review',
                status: 'REV',
                assignedTo: { name: 'Aaron Harris' },
                plannedCompletionDate: '2026-12-15T00:00:00:000+0000',
              },
              approvals: [
                {
                  ID: 'docapl-1',
                  status: 'AA',
                  approverID: '11111111111111111111111111111111',
                  requestorID: '22222222222222222222222222222222',
                  requestDate: '2026-12-01T11:00:00:000+0000',
                  approvalDate: '2026-12-03T15:00:00:000+0000',
                },
              ],
              versions: [
                {
                  ID: 'docv-1',
                  version: '2',
                  fileName: 'hero-banner.jpg',
                  entryDate: '2026-12-01T10:00:00:000+0000',
                  enteredBy: { name: 'Peter Nam' },
                  proofID: 'prf-1',
                  proofStatus: 'success',
                  proofDecision: 'Approved with changes',
                  proofStatusDate: '2026-12-02T12:00:00:000+0000',
                  proofedByUserID: '11111111111111111111111111111111',
                },
                {
                  ID: 'docv-0',
                  version: '1',
                  fileName: 'hero-banner.jpg',
                  entryDate: '2026-11-28T09:00:00:000+0000',
                  enteredBy: { name: 'Peter Nam' },
                },
              ],
            },
          },
        ],
      });
    }
    if (u.includes('/unified-approvals-connector/api/v1/approvals/DOCV/docv-1')) {
      return mockJsonResponse(200, {
        status: 'in review',
        createdAt: '2026-12-01T10:30:00.000Z',
        stages: [
          {
            stageId: 'st-1',
            name: 'Brand Review',
            status: 'approved',
            isActive: false,
            isLocked: true,
            decisionDate: '2026-12-02T09:00:00.000Z',
            participants: [
              {
                participantId: '11111111111111111111111111111111',
                participantType: 'USER',
                participantRole: 'approver',
                status: 'approved',
                decisionDate: '2026-12-02T09:00:00.000Z',
                activities: [
                  {
                    userId: '11111111111111111111111111111111',
                    notifiedAt: '2026-12-01T10:30:00.000Z',
                    openedAt: '2026-12-01T14:00:00.000Z',
                    decision: 'approved',
                    decisionDate: '2026-12-02T09:00:00.000Z',
                  },
                ],
              },
            ],
          },
          {
            stageId: 'st-2',
            name: 'Legal Review',
            status: 'in review',
            isActive: true,
            isLocked: false,
            deadlineDate: '2026-12-18T17:00:00.000Z',
            participants: [
              {
                participantId: '22222222222222222222222222222222',
                participantType: 'USER',
                participantRole: 'approver',
                status: 'notified',
              },
            ],
          },
        ],
      });
    }
    if (u.includes('/unified-approvals-connector/api/v1/approvals/DOCV/docv-0')) {
      return mockJsonResponse(200, { isApprovalActive: true });
    }
    if (u.includes('/task/task-1')) {
      return mockJsonResponse(200, {
        data: {
          ID: 'task-1',
          name: 'Creative Review',
          approvalProcessID: 'ap-1',
          currentApprovalStepID: 'step-1',
          approvalStartDate: '2026-12-01T08:00:00:000+0000',
          approverStatuses: [
            {
              ID: 'as-1',
              status: 'AA',
              lastUpdateDate: '2026-12-02T16:00:00:000+0000',
              approvedBy: { name: 'Aaron Harris' },
              approvalStep: { ID: 'step-1', name: 'Creative Director Sign-off' },
            },
          ],
        },
      });
    }
    if (u.includes('/proj/proj-1')) {
      return mockJsonResponse(200, { data: { ID: 'proj-1', name: 'Q4 Launch' } });
    }
    if (u.includes('/user/search')) {
      return mockJsonResponse(200, {
        data: [
          { ID: '11111111111111111111111111111111', name: 'Aaron Harris', title: 'Creative Director' },
          { ID: '22222222222222222222222222222222', name: 'Sarah Legal', title: 'Counsel' },
        ],
      });
    }
    return mockJsonResponse(404, {});
  };

  const res = await main(
    {
      __ow_headers: {
        authorization: 'Bearer user-ims-token',
        'x-gw-ims-org-id': '4A603BC061E191130A495FEF@AdobeOrg',
      },
      EXPECTED_IMS_ORG: '4A603BC061E191130A495FEF@AdobeOrg',
      WF_HOST: 'https://peternam-06022501.testdrive.workfront.com',
      WF_SUBDOMAIN: 'peternam-06022501',
      WF_API_KEY: 'test-api-key',
      AEM_HOST: 'https://author-p59602-e520244.adobeaemcloud.com',
      assetId: 'urn:aaid:aem:2bb4fb1c-310a-47c2-82ab-d3a1b579d075',
      assetPath: '/content/dam/workfront/hero-banner.jpg',
    },
    { fetchImpl: mockFetch }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.linked, true);
  assert.equal(res.body.links.length, 1);

  const link = res.body.links[0];
  assert.equal(link.overallStatus, 'in review');
  assert.equal(link.deadlineDate, '2026-12-18T17:00:00.000Z');
  assert.deepEqual(
    link.approvals.map((a) => a.model),
    ['unified', 'proof', 'doc-approval', 'work-item']
  );
  assert.equal(link.approvals[0].stages[0].participants[0].name, 'Aaron Harris');
  assert.equal(link.approvals[0].stages[1].participants[0].name, 'Sarah Legal');
  assert.equal(link.versions.length, 2);
  assert.ok(link.history.length >= 5);
  assert.equal(link.project.name, 'Q4 Launch');
  assert.equal(link.parent.type, 'Task');
});

test('wf-status: gracefully falls back to S2S when user passthrough returns 401', async () => {
  clearS2SCache();
  let s2sCalled = false;

  const mockFetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('ims-na1.adobelogin.com/ims/token/v3')) {
      s2sCalled = true;
      return mockJsonResponse(200, { access_token: 's2s-token', expires_in: 3600 });
    }
    if (opts.headers?.Authorization === 'Bearer bad-user-token') {
      return mockJsonResponse(401, { error: { message: 'Unauthorized' } });
    }
    if (u.includes('/docv/search')) {
      return mockJsonResponse(200, { data: [] });
    }
    return mockJsonResponse(404, {});
  };

  const res = await main(
    {
      __ow_headers: {
        authorization: 'Bearer bad-user-token',
        'x-gw-ims-org-id': '4A603BC061E191130A495FEF@AdobeOrg',
      },
      EXPECTED_IMS_ORG: '4A603BC061E191130A495FEF@AdobeOrg',
      WF_HOST: 'https://peternam-06022501.testdrive.workfront.com',
      AEM_HOST: 'https://author-p59602-e520244.adobeaemcloud.com',
      WF_CLIENT_ID: 'client-id',
      WF_CLIENT_SECRET: 'client-secret',
      assetId: 'urn:aaid:aem:2bb4fb1c-310a-47c2-82ab-d3a1b579d075',
    },
    { fetchImpl: mockFetch }
  );

  assert.equal(s2sCalled, true);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.authMode, 's2s');
  assert.equal(res.body.linked, false);
});
