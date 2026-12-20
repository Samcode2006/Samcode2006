import fs from 'node:fs/promises';
import path from 'node:path';

const token = process.env.GITHUB_TOKEN;
const outDir = path.resolve('profile/data');
const outFile = path.join(outDir, 'github.json');
const config = JSON.parse(await fs.readFile('profile/config.json', 'utf8'));
const username = config.username;

const LANG_COLORS = {
  Python: '#3572A5',
  JavaScript: '#F7DF1E',
  TypeScript: '#3178C6',
  Dart: '#0175C2',
  HTML: '#E34C26',
  CSS: '#563D7C',
  'C++': '#F34B7D',
  C: '#555555',
  Shell: '#89E051',
  Dockerfile: '#384D54',
  Java: '#B07219',
  Kotlin: '#A97BFF',
  Swift: '#F05138',
  Go: '#00ADD8',
  Rust: '#DEA584',
  JupyterNotebook: '#DA5B0B',
  'Jupyter Notebook': '#DA5B0B'
};

async function fetchWithGraphQL() {
  const query = `
    query($login: String!) {
      user(login: $login) {
        followers { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: {field: STARGAZERS, direction: DESC}) {
          totalCount
          nodes {
            stargazerCount
            languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
              edges {
                size
                node { name color }
              }
            }
          }
        }
        pullRequests { totalCount }
        issues { totalCount }
        contributionsCollection {
          totalCommitContributions
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                contributionLevel
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards-bot'
    },
    body: JSON.stringify({ query, variables: { login: username } })
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL failed: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  if (json.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data.user;
  const repos = user.repositories.nodes;
  const totalStars = repos.reduce((sum, r) => sum + r.stargazerCount, 0);

  const langMap = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages.edges) {
      const prev = langMap.get(edge.node.name) || { name: edge.node.name, color: edge.node.color || '#2699FF', size: 0 };
      prev.size += edge.size;
      langMap.set(edge.node.name, prev);
    }
  }

  const sortedLangs = [...langMap.values()].sort((a, b) => b.size - a.size);
  const totalLangBytes = sortedLangs.reduce((s, l) => s + l.size, 0) || 1;
  const topLangs = sortedLangs.slice(0, 5);
  const usedBytes = topLangs.reduce((s, l) => s + l.size, 0);
  const otherBytes = Math.max(0, totalLangBytes - usedBytes);
  const languages = topLangs.map(l => ({
    name: l.name,
    color: l.color,
    pct: Math.max(1, Math.round((l.size / totalLangBytes) * 100))
  }));
  if (otherBytes > 0 && Math.round((otherBytes / totalLangBytes) * 100) >= 1) {
    languages.push({
      name: 'Other',
      color: '#516B8C',
      pct: Math.round((otherBytes / totalLangBytes) * 100)
    });
  }
  const days = user.contributionsCollection.contributionCalendar.weeks.flatMap(w => w.contributionDays);
  const recentCommits = await fetchRecentCommits(username);

  return {
    isSample: false,
    fetchedAt: new Date().toISOString(),
    username,
    stats: {
      commits: user.contributionsCollection.totalCommitContributions,
      prs: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
      stars: totalStars,
      repos: user.repositories.totalCount,
      followers: user.followers.totalCount
    },
    languages,
    totalContributions: user.contributionsCollection.contributionCalendar.totalContributions,
    recentCommits,
    days
  };
}

async function fetchRecentCommits(login) {
  try {
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'profile-cards-bot'
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const reposRes = await fetch(
      `https://api.github.com/users/${encodeURIComponent(login)}/repos?per_page=10&type=owner&sort=pushed`,
      { headers }
    );
    if (!reposRes.ok) return [];
    const repos = (await reposRes.json())
      .filter(r => !r.fork && r.name.toLowerCase() !== login.toLowerCase())
      .slice(0, 6);

    const lists = await Promise.all(
      repos.map(async repo => {
        try {
          const r = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(login)}/${encodeURIComponent(repo.name)}/commits?per_page=5`,
            { headers }
          );
          if (!r.ok) return [];
          const commits = await r.json();
          return commits
            .filter(c => c && c.sha && c.commit?.message && !c.commit.message.startsWith('chore: update animated profile cards'))
            .map(c => ({
              hash: c.sha.slice(0, 7),
              message: c.commit.message.split('\n')[0].trim(),
              repo: repo.name,
              date: (c.commit.author?.date || c.commit.committer?.date || '').slice(0, 10)
            }))
            .filter(c => c.date);
        } catch {
          return [];
        }
      })
    );

    const seen = new Set();
    return lists
      .flat()
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter(c => {
        if (seen.has(c.hash)) return false;
        seen.add(c.hash);
        return true;
      })
      .slice(0, 5);
  } catch {
    return [];
  }
}

async function fetchPublicRest(pathOrUrl) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `https://api.github.com${pathOrUrl}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'profile-cards-bot'
    }
  });
  if (!res.ok) {
    throw new Error(`Request failed (${res.status}) for ${url}`);
  }
  return res.json();
}

async function fetchWithPublicAPIs() {
  const [user, repos, prSearch, issueSearch, contrib] = await Promise.all([
    fetchPublicRest(`/users/${encodeURIComponent(username)}`),
    fetchPublicRest(`/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner&sort=updated`),
    fetchPublicRest(`/search/issues?q=author:${encodeURIComponent(username)}+type:pr&per_page=1`).catch(() => ({ total_count: 0 })),
    fetchPublicRest(`/search/issues?q=author:${encodeURIComponent(username)}+type:issue&per_page=1`).catch(() => ({ total_count: 0 })),
    fetchPublicRest(`https://github-contributions-api.jogruber.de/v4/${encodeURIComponent(username)}?y=last`)
  ]);

  const ownRepos = repos.filter(r => !r.fork);
  const totalStars = ownRepos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);

  // Aggregate real language bytes across top non-fork repos
  const langMap = new Map();
  const langResults = await Promise.all(
    ownRepos.slice(0, 30).map(r => fetchPublicRest(r.languages_url).catch(() => ({})))
  );
  for (const repoLangs of langResults) {
    for (const [name, size] of Object.entries(repoLangs)) {
      const prev = langMap.get(name) || { name, color: LANG_COLORS[name] || '#2699FF', size: 0 };
      prev.size += size;
      langMap.set(name, prev);
    }
  }

  const sortedLangs = [...langMap.values()].sort((a, b) => b.size - a.size);
  const totalLangBytes = sortedLangs.reduce((s, l) => s + l.size, 0) || 1;
  const topLangs = sortedLangs.slice(0, 5);
  const usedBytes = topLangs.reduce((s, l) => s + l.size, 0);
  const otherBytes = Math.max(0, totalLangBytes - usedBytes);
  const languages = topLangs.map(l => ({
    name: l.name,
    color: l.color,
    pct: Math.max(1, Math.round((l.size / totalLangBytes) * 100))
  }));
  if (otherBytes > 0 && Math.round((otherBytes / totalLangBytes) * 100) >= 1) {
    languages.push({
      name: 'Other',
      color: '#516B8C',
      pct: Math.round((otherBytes / totalLangBytes) * 100)
    });
  }

  const levelNames = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
  const days = (contrib.contributions || []).map(d => ({
    date: d.date,
    contributionCount: d.count || 0,
    contributionLevel: levelNames[d.level] || 'NONE'
  }));
  const totalContributions = days.reduce((s, d) => s + d.contributionCount, 0);

  const recentCommits = await fetchRecentCommits(username);

  return {
    isSample: false,
    fetchedAt: new Date().toISOString(),
    username,
    stats: {
      commits: totalContributions,
      prs: prSearch.total_count || 0,
      issues: issueSearch.total_count || 0,
      stars: totalStars,
      repos: ownRepos.length,
      followers: user.followers || 0
    },
    languages,
    totalContributions,
    recentCommits,
    days
  };
}

const output = token ? await fetchWithGraphQL() : await fetchWithPublicAPIs();
await fs.mkdir(outDir, { recursive: true });
await fs.writeFile(outFile, JSON.stringify(output, null, 2));
console.log(`Saved REAL GitHub data for ${username} (${token ? 'GraphQL' : 'public REST'}) to ${outFile}`);
console.log('Stats:', output.stats);
console.log('Languages:', output.languages.map(l => `${l.name} ${l.pct}%`).join(', '));
console.log('Total contributions (last year):', output.totalContributions);
