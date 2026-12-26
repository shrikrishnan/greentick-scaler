const API = 'https://api.github.com';

export class GitHub {
  constructor({ token, owner, repo, branch = 'main' }) {
    this.token = token;
    this.owner = owner;
    this.repo = repo;
    this.branch = branch;
  }

  path(p) {
    return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}${p}`;
  }

  async request(method, path, body, accept = 'application/vnd.github+json') {
    // GitHub sends max-age=60; a cached branch head makes the next commit a non-fast-forward.
    const r = await fetch(API + path, {
      method,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) {
      const text = await r.text();
      const e = new Error(`GitHub ${method} ${path.replace(/\?.*/, '')} -> ${r.status} ${text.slice(0, 200)}`);
      e.status = r.status;
      throw e;
    }
    if (r.status === 204) return null;
    return accept.includes('raw') ? r.text() : r.json();
  }

  async checkAccess() {
    const repo = await this.request('GET', this.path(''));
    return { fullName: repo.full_name, private: repo.private, defaultBranch: repo.default_branch, url: repo.html_url };
  }

  async login() {
    return (await this.request('GET', '/user')).login;
  }

  // Uses the repository if it exists, otherwise creates it (private, with a README so it has a branch).
  async ensureRepo({ isPrivate = true } = {}) {
    try {
      return { ...(await this.checkAccess()), created: false };
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    const repo = await this.request('POST', '/user/repos', {
      name: this.repo,
      private: isPrivate,
      auto_init: true,
      description: 'My accepted Scaler Academy solutions, synced by ScalerHub',
    });
    return { fullName: repo.full_name, private: repo.private, defaultBranch: repo.default_branch, url: repo.html_url, created: true };
  }

  async readText(file) {
    try {
      return await this.request('GET', this.path(`/contents/${file}?ref=${encodeURIComponent(this.branch)}`), null, 'application/vnd.github.raw+json');
    } catch (e) {
      if (e.status === 404 || e.status === 409) return null;
      throw e;
    }
  }

  async head() {
    try {
      const ref = await this.request('GET', this.path(`/git/ref/heads/${this.branch}`));
      return ref.object.sha;
    } catch (e) {
      if (e.status === 404 || e.status === 409) return null;
      throw e;
    }
  }

  async initialize() {
    const content = btoa('# Scaler Academy solutions\n');
    await this.request('PUT', this.path('/contents/README.md'), { message: 'Initialize repository', content });
  }

  // One commit for all files (Git Data API), retried if the branch moved meanwhile.
  async commitFiles(files, message) {
    const attempts = 5;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) await new Promise(r => setTimeout(r, 1000 * attempt));
      const head = await this.head();
      if (!head) {
        await this.initialize();
        continue;
      }
      const parent = await this.request('GET', this.path(`/git/commits/${head}`));
      const tree = await this.request('POST', this.path('/git/trees'), {
        base_tree: parent.tree.sha,
        tree: files.map(f => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })),
      });
      if (tree.sha === parent.tree.sha) return { sha: head, unchanged: true };
      const commit = await this.request('POST', this.path('/git/commits'), { message, tree: tree.sha, parents: [head] });
      try {
        await this.request('PATCH', this.path(`/git/refs/heads/${this.branch}`), { sha: commit.sha });
        return { sha: commit.sha, unchanged: false };
      } catch (e) {
        if (e.status !== 422 || attempt === attempts - 1) throw e;
      }
    }
    throw new Error('Could not update the branch');
  }
}
