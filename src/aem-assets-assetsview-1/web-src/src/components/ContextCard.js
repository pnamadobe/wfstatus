import React from 'react';
import {
  Flex,
  Heading,
  Link,
  Text,
  Well,
} from '@adobe/react-spectrum';
import { formatDateOnly } from '../utils/dates';

function Row({ label, value, href }) {
  if (!value) return null;
  return (
    <Flex justifyContent="space-between" gap="size-100" wrap>
      <Text UNSAFE_style={{ fontSize: 12, opacity: 0.7 }}>{label}</Text>
      {href ? (
        <Link UNSAFE_style={{ fontSize: 12 }}>
          <a href={href} target="_blank" rel="noopener noreferrer">
            {value}
          </a>
        </Link>
      ) : (
        <Text UNSAFE_style={{ fontSize: 12, fontWeight: 500, textAlign: 'right' }}>
          {value}
        </Text>
      )}
    </Flex>
  );
}

export default function ContextCard({ link }) {
  if (!link) return null;
  const { project, parent, description } = link;

  return (
    <Flex direction="column" gap="size-100">
      <Heading level={4} margin={0}>
        Workfront Context
      </Heading>
      <Well margin={0} UNSAFE_style={{ padding: '10px 12px' }}>
        <Flex direction="column" gap="size-75">
          {project && (
            <>
              <Row label="Project" value={project.name} href={project.url} />
              <Row label="Project status" value={project.status} />
              <Row label="Owner" value={project.owner} />
              <Row label="Program" value={project.program} />
              <Row label="Portfolio" value={project.portfolio} />
              <Row
                label="Target date"
                value={formatDateOnly(project.plannedCompletionDate)}
              />
            </>
          )}
          {parent && (
            <>
              <Row label={parent.type} value={parent.name} href={parent.url} />
              <Row label={`${parent.type} status`} value={parent.status} />
              <Row label="Assignee" value={parent.assignee} />
              <Row label="Due date" value={formatDateOnly(parent.dueDate)} />
            </>
          )}
          {description && <Row label="Notes" value={description} />}
        </Flex>
      </Well>
    </Flex>
  );
}
