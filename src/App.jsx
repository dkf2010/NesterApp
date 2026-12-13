import { useState, useEffect, useMemo, useRef } from 'react';
import { latLng } from 'leaflet';
import Map from './components/Map';
import AddNestButton from './components/AddNestButton';
import NestBottomSheet from './components/NestBottomSheet';
import NestSearch from './components/NestSearch';
import LoginScreen from './screens/LoginScreen';
import ForgotPasswordScreen from './screens/ForgotPasswordScreen';
import ResetPasswordScreen from './screens/ResetPasswordScreen';
import ChangePasswordScreen from './screens/ChangePasswordScreen';
import UserManagementScreen from './screens/UserManagementScreen';
import AdminLogsScreen from './screens/AdminLogsScreen';
import { loadNests, addNest, addLogToNest, deleteNest, updateNestLocation, updateNestName, fetchNearestAmenityName } from './services/nestService';
import { subscribeSyncStatus } from './services/syncService';
import { getCachedNests } from './services/db';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import SyncQueueModal from './components/SyncQueueModal';
import { LogOut, KeyRound, Users, Egg, ScrollText, WifiOff, RefreshCw, CloudUpload, Settings, Search } from 'lucide-react';
import { getNestStatus } from './nestStatus';
import './App.css';

const SEARCH_RADIUS_METERS = 2000;

function MainApp() {
  const { isAuthenticated } = useAuth();
  const [showForgot, setShowForgot] = useState(false);
  const resetToken = new URLSearchParams(window.location.search).get('reset_token');

  useEffect(() => {
    if (!showForgot || isAuthenticated) return;
    const handleKeyDown = event => {
      if (event.key === 'Escape') setShowForgot(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showForgot, isAuthenticated]);

  if (!isAuthenticated && resetToken) {
    return <ResetPasswordScreen token={resetToken} onBackToLogin={() => window.location.href = '/'} />;
  }
  if (!isAuthenticated && showForgot) {
    return <ForgotPasswordScreen onBackToLogin={() => setShowForgot(false)} />;
  }
  if (!isAuthenticated) {
    return <LoginScreen onForgotPassword={() => setShowForgot(true)} />;
  }

  return <AuthenticatedApp />;
}

function AuthenticatedApp() {
  const { token, logout, user } = useAuth();
  const [nests, setNests] = useState([]);
  const [isAddingMode, setIsAddingMode] = useState(false);
  const [movingNest, setMovingNest] = useState(null);
  const [selectedNest, setSelectedNest] = useState(null);
  const [visibleNests, setVisibleNests] = useState([]);
  const [searchPlace, setSearchPlace] = useState(null);
  const [mapFocus, setMapFocus] = useState(null);
  const nearbyNests = useMemo(() => {
    if (!searchPlace) return [];
    const center = latLng(searchPlace.lat, searchPlace.lng);
    return nests
      .filter(nest => !nest.isLoading)
      .map(nest => ({ nest, distance: center.distanceTo([nest.lat, nest.lng]) }))
      .filter(({ distance }) => distance <= SEARCH_RADIUS_METERS)
      .sort((a, b) => a.distance - b.distance);
  }, [nests, searchPlace]);
  const mapNests = useMemo(() =>
    searchPlace ? [...nearbyNests.map(({ nest }) => nest), ...nests.filter(nest => nest.isLoading)] : nests,
  [searchPlace, nearbyNests, nests]);

  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showUserManagement, setShowUserManagement] = useState(false);
  const [showAdminLogs, setShowAdminLogs] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showQueueModal, setShowQueueModal] = useState(false);
  const [queueModalTab, setQueueModalTab] = useState('settings');
  const [syncStatus, setSyncStatus] = useState({ isSyncing: false, pendingCount: 0, isOnline: navigator.onLine });
  const [showSearch, setShowSearch] = useState(false);
  const searchButton = useRef(null);

  // Helper to refresh data from server
  const refreshNests = async () => {
    const data = await loadNests(token);
    if (data) setNests(data);
  };

  // Subscribe to offline/sync status
  useEffect(() => {
    const unsubscribe = subscribeSyncStatus((status) => {
      setSyncStatus(status);
    });

    const handleSyncCompleted = () => {
      loadNests(token).then(data => {
        if (data) setNests(data);
      });
    };
    window.addEventListener('sync:completed', handleSyncCompleted);

    return () => {
      unsubscribe();
      window.removeEventListener('sync:completed', handleSyncCompleted);
    };
  }, [token]);

  useEffect(() => {
    let active = true;
    loadNests(token).then(data => {
      if (active && data) setNests(data);
    });
    return () => { active = false; };
  }, [token]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (showQueueModal) setShowQueueModal(false);
        if (showStats) setShowStats(false);
        if (selectedNest) setSelectedNest(null);
        if (showAdminLogs) setShowAdminLogs(false);
        if (showUserManagement) setShowUserManagement(false);
        if (showChangePassword) setShowChangePassword(false);
        if (isAddingMode) setIsAddingMode(false);
        if (movingNest) setMovingNest(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showQueueModal, showStats, selectedNest, showAdminLogs, showUserManagement, showChangePassword, isAddingMode, movingNest]);

  // Calculate eggs swapped today for visible nests
  const todayStr = new Date().toLocaleDateString('de-DE');
  const swappedEggsToday = visibleNests.reduce((total, nest) => {
    if (!nest.logs) return total;
    const swapsToday = nest.logs.filter(log => {
      const logDateStr = new Date(log.timestamp).toLocaleDateString('de-DE');
      return logDateStr === todayStr &&
        log.action.startsWith('Taubeneier gegen Kunststoffeier getauscht');
    });

    if (swapsToday.length === 0) return total;

    // Use only the latest swap for the day to prevent additive bug when user corrects an entry (e.g. from 1 to 2 eggs)
    swapsToday.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const latestSwap = swapsToday[0];

    const match = latestSwap.action.match(/\((\d+) Ei(?:er)?\)/);
    const eggsFromSwap = match ? parseInt(match[1], 10) : 2;

    return total + eggsFromSwap;
  }, 0);

  // Calculate visible nest status counts
  const countVisibleNestsByStatus = () => {
    const counts = { neu: 0, getauscht: 0, verlassen: 0, entfernt: 0, bebruetet: 0, zu_weit: 0, kueken: 0 };
    visibleNests.forEach(nest => {
      if (!nest.logs || nest.logs.length === 0) {
        counts.neu++;
        return;
      }

      const action = getNestStatus(nest);

      if (action.startsWith('Taubeneier gegen Kunststoffeier getauscht')) {
        const match = action.match(/\((\d+) Ei(?:er)?\)/);
        counts.getauscht += match ? parseInt(match[1], 10) : 2;
      }
      else if (action.startsWith('Eier zu weit')) {
        const match = action.match(/\((\d+) Ei(?:er)?\)/);
        counts.zu_weit += match ? parseInt(match[1], 10) : 2;
      }
      else if (action === 'Nest verlassen') counts.verlassen++;
      else if (action.startsWith('Kunststoffeier entfernt')) {
        const match = action.match(/\((\d+) Ei(?:er)?\)/);
        counts.entfernt += match ? parseInt(match[1], 10) : 2;
      }
      else if (action.startsWith('Kunststoffeier werden bebrütet')) {
        const match = action.match(/\((\d+) Ei(?:er)?\)/);
        counts.bebruetet += match ? parseInt(match[1], 10) : 2;
      }
      else if (action.startsWith('Küken')) {
        const match = action.match(/\((\d+) Küken\)/);
        counts.kueken += match ? parseInt(match[1], 10) : 2;
      }
      else counts.neu++;
    });
    return counts;
  };
  const statusCounts = countVisibleNestsByStatus();


  const handleToggleAddMode = () => {
    if (movingNest) {
      setMovingNest(null);
    } else {
      setIsAddingMode(!isAddingMode);
    }
    setSelectedNest(null);
  };

  const handleMapClick = async (latlng) => {
    if (isAddingMode) {
      setIsAddingMode(false); // Stop adding mode immediately

      // Immediately display a temporary loading pin
      const tempId = 'temp-' + Date.now();
      const tempNest = {
        id: tempId,
        lat: latlng.lat,
        lng: latlng.lng,
        name: 'Lädt...',
        isLoading: true,
        logs: []
      };
      setNests(prev => [...prev, tempNest]);

      // Fetch nearest amenity from OSM to auto-name the nest in the background
      const autoName = await fetchNearestAmenityName(latlng.lat, latlng.lng);
      await addNest(latlng, autoName, token);

      // Refresh will strip out the purely local tempNest and fetch the real one from DB
      await refreshNests();
      setSelectedNest(null);
    } else if (movingNest) {
      const success = await updateNestLocation(movingNest.id, latlng, token);
      if (success) {
        await refreshNests();
        setMovingNest(null);
        setSelectedNest(null);
      }
    } else {
      setSelectedNest(null);
    }
  };

  const handleNestAction = async (actionLabel) => {
    if (!selectedNest) return;
    await addLogToNest(selectedNest.id, actionLabel, token);
    await refreshNests();
    setSelectedNest(null); // Close the bottom sheet
  };

  const handleTitleChange = async (nestId, newName) => {
    const success = await updateNestName(nestId, newName, token);
    if (success) {
      await refreshNests();
      const cached = await getCachedNests();
      const updatedNest = cached.find(n => n.id === nestId);
      if (updatedNest) setSelectedNest(updatedNest);
    }
  };

  const handlePhotoUploaded = async (nestId) => {
    await refreshNests();
    const cached = await getCachedNests();
    const updatedNest = cached.find(n => n.id === nestId);
    if (updatedNest) setSelectedNest(updatedNest);
  };

  const handleLogDeleted = async (nestId) => {
    await refreshNests();
    const cached = await getCachedNests();
    const updatedNest = cached.find(n => n.id === nestId);
    if (updatedNest) setSelectedNest(updatedNest);
  };

  const handleDeleteRequest = async (nestId) => {
    if (window.confirm("Soll das Nest wirklich gelöscht werden?")) {
      await deleteNest(nestId, token);
      await refreshNests();
      setSelectedNest(null);
    }
  };

  const handleMoveRequest = (nest) => {
    setSelectedNest(null);
    setMovingNest(nest);
    setIsAddingMode(false);
  };

  const handleNestSelect = (nest) => {
    setSelectedNest(nest);
    setIsAddingMode(false);
    setMovingNest(null);
  };

  const handleSearchNestSelect = (nest) => {
    handleNestSelect(nest);
    setMapFocus({ lat: nest.lat, lng: nest.lng });
  };

  const handleSearchPlaceChange = (place) => {
    setSearchPlace(place);
    if (place) {
      handleNestSelect(null);
      setMapFocus({ lat: place.lat, lng: place.lng, radius: SEARCH_RADIUS_METERS });
    } else {
      setMapFocus(null);
    }
  };

  const openSearch = () => {
    setShowStats(false);
    setShowQueueModal(false);
    setShowChangePassword(false);
    setShowUserManagement(false);
    setShowAdminLogs(false);
    setIsAddingMode(false);
    setMovingNest(null);
    setShowSearch(true);
  };

  const closeSearch = () => {
    if (searchPlace) handleSearchPlaceChange(null);
    setShowSearch(false);
    requestAnimationFrame(() => searchButton.current?.focus());
  };

  return (
    <div className="app-container">
      <header className={`app-header glass${showSearch ? ' app-header-search' : ''}`}>
        {showSearch ? (
          <NestSearch
            nests={nests}
            nearbyNests={nearbyNests}
            place={searchPlace}
            radius={SEARCH_RADIUS_METERS}
            onPlaceChange={handleSearchPlaceChange}
            onNestSelect={handleSearchNestSelect}
            onClose={closeSearch}
          />
        ) : (
          <>
            <div className="app-header-tools">
              {user?.is_admin && (
                <>
                  <button
                    className="app-header-button"
                    onClick={() => {
                      setShowChangePassword(false);
                      setShowUserManagement(!showUserManagement);
                      setShowAdminLogs(false);
                    }}
                    aria-label="Benutzerverwaltung"
                  >
                    <Users size={20} />
                  </button>
                  <button
                    className="app-header-button"
                    onClick={() => {
                      setShowChangePassword(false);
                      setShowUserManagement(false);
                      setShowAdminLogs(!showAdminLogs);
                    }}
                    aria-label="App-Logs"
                  >
                    <ScrollText size={20} />
                  </button>
                </>
              )}
              <button
                className="app-header-button"
                onClick={() => {
                  setShowUserManagement(false);
                  setShowChangePassword(!showChangePassword);
                }}
                aria-label="Passwort ändern"
              >
                <KeyRound size={20} />
              </button>
              <button
                className="app-header-button"
                onClick={() => {
                  setQueueModalTab('settings');
                  setShowQueueModal(true);
                }}
                aria-label="Einstellungen & Lokaler Speicher"
                title="Einstellungen, Speicher & Warteschlange"
              >
                <Settings size={20} />
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, justifyContent: 'center' }}>
              <h1 onClick={() => setShowStats(!showStats)} style={{ cursor: 'pointer', margin: 0 }}>NesterApp</h1>
              {!syncStatus.isOnline && (
                <button
                  className="sync-badge offline"
                  onClick={() => {
                    setQueueModalTab('queue');
                    setShowQueueModal(true);
                  }}
                  title="Offline: Warteschlange ansehen"
                >
                  <WifiOff size={14} />
                  {syncStatus.pendingCount > 0 ? `${syncStatus.pendingCount}` : ''}
                </button>
              )}
              {syncStatus.isOnline && syncStatus.isSyncing && (
                <button
                  className="sync-badge syncing"
                  onClick={() => {
                    setQueueModalTab('queue');
                    setShowQueueModal(true);
                  }}
                  title="Synchronisiere: Warteschlange ansehen"
                >
                  <RefreshCw size={14} className="spin-icon" />
                  {syncStatus.pendingCount > 0 ? `${syncStatus.pendingCount}` : ''}
                </button>
              )}
              {syncStatus.isOnline && !syncStatus.isSyncing && syncStatus.pendingCount > 0 && (
                <button
                  className="sync-badge pending"
                  onClick={() => {
                    setQueueModalTab('queue');
                    setShowQueueModal(true);
                  }}
                  title="Warteschlange ansehen und verwalten"
                >
                  <CloudUpload size={14} />
                  {syncStatus.pendingCount}
                </button>
              )}
            </div>
            <div className="app-header-tools">
              <button ref={searchButton} className="app-header-button" onClick={openSearch} aria-label="Suche öffnen">
                <Search size={20} />
              </button>
              <button className="app-header-button" onClick={logout} aria-label="Abmelden">
                <LogOut size={20} />
              </button>
            </div>
          </>
        )}
      </header>

      {showQueueModal && (
        <SyncQueueModal
          initialTab={queueModalTab}
          onClose={() => setShowQueueModal(false)}
        />
      )}

      {showChangePassword && (
        <div style={{ position: 'absolute', top: '70px', left: '50%', transform: 'translateX(-50%)', zIndex: 1000, width: '90%', maxWidth: '400px' }}>
          <ChangePasswordScreen onClose={() => setShowChangePassword(false)} />
        </div>
      )}

      {showUserManagement && (
        <div style={{ position: 'absolute', top: '70px', left: '50%', transform: 'translateX(-50%)', zIndex: 1000, width: '90%', maxWidth: '400px' }}>
          <UserManagementScreen onClose={() => setShowUserManagement(false)} />
        </div>
      )}

      {showAdminLogs && (
        <AdminLogsScreen onClose={() => setShowAdminLogs(false)} />
      )}

      {showStats && (
        <div className="glass" style={{
          position: 'absolute',
          top: '70px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 1000,
          padding: '0.8rem 1.2rem',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-lg)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          fontWeight: '600',
          fontSize: '1rem',
          color: 'var(--primary-color)',
          border: '1px solid var(--border-color)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1rem' }}>
            <Egg size={20} />
            <span>{swappedEggsToday} Eier heute im sichtbaren Bereich getauscht</span>
          </div>

          <div style={{ fontSize: '0.85rem', color: 'var(--text-color)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.2rem', color: 'var(--text-muted)' }}>
              <span>Legend / Aktueller Bildausschnitt</span>
              <span>Anzahl</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#3b82f6', flexShrink: 0 }}></div>
                <span>Neues Nest / Nest angelegt</span>
              </div>
              <span style={{ fontWeight: 'bold' }}>{statusCounts.neu}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#22c55e', flexShrink: 0 }}></div>
                <span>Eier gegen Kunststoff getauscht</span>
              </div>
              <span style={{ fontWeight: 'bold' }}>{statusCounts.getauscht}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#eab308', flexShrink: 0 }}></div>
                <span>Kunststoffeier werden bebrütet</span>
              </div>
              <span style={{ fontWeight: 'bold' }}>{statusCounts.bebruetet}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#ef4444', flexShrink: 0 }}></div>
                <span>Kunststoff-Eier entfernt</span>
              </div>
              <span style={{ fontWeight: 'bold' }}>{statusCounts.entfernt}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#f97316', flexShrink: 0 }}></div>
                <span>Eier zu weit</span>
              </div>
              <span style={{ fontWeight: 'bold' }}>{statusCounts.zu_weit}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#f9a8d4', flexShrink: 0 }}></div>
                <span>Küken</span>
              </div>
              <span style={{ fontWeight: 'bold' }}>{statusCounts.kueken}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#a855f7', flexShrink: 0 }}></div>
                <span>Nest verlassen</span>
              </div>
              <span style={{ fontWeight: 'bold' }}>{statusCounts.verlassen}</span>
            </div>
          </div>
        </div>
      )}

      <div className="map-wrapper">
        <Map
          nests={mapNests}
          focus={mapFocus}
          searchPlace={searchPlace}
          searchRadius={SEARCH_RADIUS_METERS}
          onNestSelect={handleNestSelect}
          onMapClick={handleMapClick}
          onVisibleNestsChange={setVisibleNests}
        />
      </div>

      {(!selectedNest) && (
        <AddNestButton
          isAdding={isAddingMode}
          isMoving={!!movingNest}
          onClick={handleToggleAddMode}
        />
      )}

      {selectedNest && (
        <NestBottomSheet
          nest={selectedNest}
          onClose={() => setSelectedNest(null)}
          onAction={handleNestAction}
          onTitleChange={handleTitleChange}
          onDeleteRequest={handleDeleteRequest}
          onMoveRequest={handleMoveRequest}
          onPhotoUploaded={handlePhotoUploaded}
          onLogDeleted={handleLogDeleted}
        />
      )}
    </div>
  );
}

// Wrap the app with the AuthProvider so the context is available
export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}
