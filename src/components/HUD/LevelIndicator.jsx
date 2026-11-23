import { useGameEvent } from '../../hooks/useGameEvent';

export default function LevelIndicator() {
    const levelData = useGameEvent('level-changed', null);
    const zoneData = useGameEvent('zone-changed', { name: '' });

    if (!levelData) return null;

    const zoneName = zoneData?.name || '';

    return (
        <div className="level-indicator">
            <span className="level-number">{levelData.bonus ? '★' : `L${levelData.id}`}</span>
            <span className="level-name">
                {levelData.name || ''}
                {zoneName && <span className="level-zone">: {zoneName}</span>}
            </span>
        </div>
    );
}
