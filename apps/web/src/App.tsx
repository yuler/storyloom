import { Navigate, Route, Routes } from "react-router";
import { StorageDashboard } from "@/components/storage/StorageDashboard";
import { UsageDashboard } from "@/components/usage/UsageDashboard";
import { WorkspaceLayout } from "@/layouts/WorkspaceLayout";
import { EpisodeWorkspaceRoute } from "@/routes/EpisodeWorkspaceRoute";
import {
  CharacterRoute,
  EpisodeRedirect,
  HomeRedirect,
  ProjectAssetsRoute,
  ProjectRedirect,
  ProjectSettingsRoute,
  ProjectsLobbyRoute,
} from "@/routes/WorkspaceRoutes";

export function App() {
  return (
    <Routes>
      <Route element={<WorkspaceLayout />}>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/projects" element={<ProjectsLobbyRoute />} />
        <Route path="/projects/:projectId" element={<ProjectRedirect />} />
        <Route
          path="/projects/:projectId/assets"
          element={<ProjectAssetsRoute />}
        />
        <Route
          path="/projects/:projectId/settings"
          element={<ProjectSettingsRoute />}
        />
        <Route
          path="/projects/:projectId/characters/:characterId"
          element={<CharacterRoute mode="project" />}
        />
        <Route
          path="/projects/:projectId/episodes/:episodeId"
          element={<EpisodeRedirect />}
        />
        <Route
          path="/projects/:projectId/episodes/:episodeId/:view"
          element={<EpisodeWorkspaceRoute />}
        />
        <Route path="/characters" element={<CharacterRoute mode="global" />} />
        <Route
          path="/characters/:characterId"
          element={<CharacterRoute mode="global" />}
        />
        <Route path="/usage" element={<UsageDashboard />} />
        <Route path="/storage" element={<StorageDashboard />} />
        <Route
          path="/storage/projects/:projectId"
          element={<StorageDashboard />}
        />
        <Route
          path="/storage/projects/:projectId/episodes/:episodeId"
          element={<StorageDashboard />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
