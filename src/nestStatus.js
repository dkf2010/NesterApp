export function getNestStatus(nest) {
    const statusLog = nest.logs?.find(({ action }) =>
        !action.startsWith('Name geändert zu') &&
        !action.startsWith('Nest angelegt') &&
        !action.startsWith('Foto hinzugefügt') &&
        !action.startsWith('Foto gelöscht')
    );
    return statusLog?.action ?? 'Neues Nest';
}
