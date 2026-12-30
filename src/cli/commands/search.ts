import { defineCommand } from 'citty';
import {
	type RegistryServer,
	search_registry,
} from '../../core/registry-api.js';
import { registry_install_config } from '../../core/registry-install.js';
import { redact_text } from '../../utils/redact.js';
import { error, output } from '../output.js';

function npm_command(entry: RegistryServer): string {
	const review = '⚠ review npm package settings before installing';
	try {
		const { server, required_env } = registry_install_config(entry);
		// Only join simple words that need no shell-specific quoting.
		const words = [server.command ?? '', ...(server.args ?? [])];
		if (
			required_env.length ||
			entry.packages.some((pkg) =>
				pkg.runtimeArguments?.some((arg) => arg.isSecret),
			) ||
			!words.every((word) => /^[\w@./:+=-]+$/.test(word))
		) {
			return review;
		}
		const command = words.join(' ');
		return redact_text(command) === command ? command : review;
	} catch {
		// An unsupported entry must not hide other search results.
		return review;
	}
}

function install_hint(entry: RegistryServer): string {
	const { packages } = entry;
	const npm = packages.find((pkg) => pkg.registryType === 'npm');
	const selected = npm ?? packages[0];
	if (!selected) return '⚠ no package published';
	const version = selected.version ? `@${selected.version}` : '';
	switch (selected.registryType) {
		case 'npm': {
			if (
				packages.some(
					(pkg) =>
						pkg.registryType === 'npm' &&
						pkg.packageArguments?.length,
				)
			) {
				return npm_command(entry);
			}
			const runner = selected.runtimeHint ?? 'npx';
			return `${runner} -y ${selected.identifier}${version}`;
		}
		case 'oci':
			return `docker run ${selected.identifier}`;
		default:
			return `${selected.registryType}: ${selected.identifier}${version}`;
	}
}

function format_date(iso?: string): string {
	if (!iso) return 'unknown';
	return iso.slice(0, 10);
}

function format_human(server: RegistryServer): string {
	const lines: string[] = [];
	const version = server.version ? `@${server.version}` : '';
	lines.push(`${server.name}${version}`);
	if (server.description) {
		lines.push(`  ${server.description.split('\n')[0]}`);
	}
	lines.push(
		server.source_repo
			? `  source: ${server.source_repo}`
			: '  source: ⚠ no source repo linked',
	);
	lines.push(`  published: ${format_date(server.published_at)}`);
	lines.push(`  install: ${install_hint(server)}`);
	return lines.join('\n');
}

export default defineCommand({
	meta: {
		name: 'search',
		description: 'Search the official MCP Registry for servers',
	},
	args: {
		query: {
			type: 'positional',
			description: 'Search query',
			required: true,
		},
		limit: {
			type: 'string',
			description: 'Maximum results (default: 10)',
		},
		json: {
			type: 'boolean',
			description: 'Output as JSON',
			default: false,
		},
	},
	async run({ args }) {
		const limit = args.limit ? Number.parseInt(args.limit, 10) : 10;
		if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
			error('Invalid --limit. Use a number between 1 and 100.');
		}

		let results: RegistryServer[];
		try {
			results = await search_registry(args.query, limit);
		} catch (err) {
			const message =
				err instanceof Error ? err.message : 'Registry search failed';
			if (args.json) {
				output({ error: message }, true);
				process.exit(1);
			}
			error(message);
		}

		if (args.json) {
			output(results, true);
			return;
		}

		if (results.length === 0) {
			console.log(
				`No servers found for '${args.query}' in the official MCP Registry.`,
			);
			return;
		}

		console.log(
			`Found ${results.length} server(s) in the official MCP Registry:\n`,
		);
		for (const server of results) {
			console.log(format_human(server));
			console.log('');
		}
		console.log(
			'Note: the registry is minimally moderated — prefer entries with a linked source repo and pinned versions.',
		);
	},
});
