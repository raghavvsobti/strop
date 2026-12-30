import unittest
from api_deploy_scope import PLAY_PREP, should_deploy


class DeploymentScopeTest(unittest.TestCase):
    def test_only_play_preparation_skips(self):
        self.assertFalse(should_deploy(PLAY_PREP))

    def test_api_and_preparation_still_deploy(self):
        self.assertTrue(should_deploy(PLAY_PREP | {"apps/api/src/app.ts"}))

    def test_database_and_domain_changes_still_deploy(self):
        self.assertTrue(should_deploy({"docs/PLAY_STORE.md", "apps/api/migrations/009.sql"}))
        self.assertTrue(should_deploy({"packages/domain/src/index.ts"}))

    def test_normal_ci_only_and_empty_pushes_still_deploy(self):
        self.assertTrue(should_deploy({".github/workflows/ci.yml"}))
        self.assertTrue(should_deploy(set()))

    def test_mixed_unknown_path_does_not_skip(self):
        self.assertTrue(should_deploy({"docs/PLAY_STORE.md", "apps/mobile/app/index.tsx"}))


if __name__ == "__main__":
    unittest.main()
