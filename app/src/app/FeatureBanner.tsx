import { Box, Group, Text } from '@mantine/core'
import { IconArrowRight } from '@tabler/icons-react'
import { Link } from 'react-router'

const DISC_MANAGEMENT_PATH = '/discs#disc-management'

/**
 * Slim banner at the top of every page announcing Disc management. Clicking
 * it jumps to the Discs page, opens the Disc management accordion, and
 * scrolls it into view.
 */
export function FeatureBanner() {
  return (
    <Link
      to={DISC_MANAGEMENT_PATH}
      style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}
    >
      <Box
        bg="var(--mantine-primary-color-light)"
        c="var(--mantine-primary-color-text)"
        py={5}
        px={10}
        style={{
          borderBottom: '1px solid var(--mantine-primary-color-light-hover)',
        }}
      >
        <Group justify="center" gap={6} wrap="wrap">
          <Text size="sm" fw={600}>
            New feature: Disc management
          </Text>
          <IconArrowRight size={14} />
        </Group>
      </Box>
    </Link>
  )
}
