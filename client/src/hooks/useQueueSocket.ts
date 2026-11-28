import { useState, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import { QueueSnapshot } from '../types';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL } from '../lib/api';

export function useQueueSocket(queueId: string | null, token?: string) {
  const { token: authToken } = useAuth();
  const [snapshot, setSnapshot] = useState<QueueSnapshot | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [turnAlert, setTurnAlert] = useState<{ message: string; patientsAhead: number } | null>(null);

  useEffect(() => {
    if (!queueId) return;

    const socket = io(API_BASE_URL || undefined, {
      auth: { token: authToken },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000
    });

    const onConnect = () => {
      setIsConnected(true);
      socket?.emit('queue:join', { queueId, token });
    };

    const onDisconnect = () => {
      setIsConnected(false);
    };

    const onSnapshot = (data: QueueSnapshot) => {
      setSnapshot(data);
    };

    const onUpdated = (data: QueueSnapshot) => {
      setSnapshot(data);
    };

    const onTurnApproaching = (alert: { message: string; patientsAhead: number; token: string }) => {
      if (!token || alert.token === token) {
        setTurnAlert(alert);
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('queue:snapshot', onSnapshot);
    socket.on('queue:updated', onUpdated);
    socket.on('queue:turn-approaching', onTurnApproaching);

    if (socket.connected) {
      onConnect();
    }

    return () => {
      socket?.emit('queue:leave', { queueId });
      socket?.off('connect', onConnect);
      socket?.off('disconnect', onDisconnect);
      socket?.off('queue:snapshot', onSnapshot);
      socket?.off('queue:updated', onUpdated);
      socket?.off('queue:turn-approaching', onTurnApproaching);
      socket?.disconnect();
    };
  }, [queueId, token, authToken]);

  const dismissTurnAlert = useCallback(() => {
    setTurnAlert(null);
  }, []);

  return {
    snapshot,
    isConnected,
    turnAlert,
    dismissTurnAlert
  };
}
