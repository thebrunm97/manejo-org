import { useAuthCore } from '../context/AuthCoreContext';
import { useSyncEngine } from '../hooks/offline/useSyncEngine';
import { PendenciasOffline } from './PendenciasOffline';

/**
 * Monta a fila offline fora do bundle inicial (lazy loaded), removendo
 * zod/idb/serviços de caderno do primeiro load.
 */
export default function OfflineSyncEngine() {
    const { user } = useAuthCore();
    const { syncPendingRecords } = useSyncEngine(user?.id);

    if (!user) return null;
    return <PendenciasOffline userId={user.id} onEnviarAgora={() => syncPendingRecords(true)} />;
}
