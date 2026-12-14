import { bindAppReady } from './utils/app-ready';
(function () {
  const state = {
    cameraSelecionada: '',
    historico: [] as Array<Record<string, unknown>>,
    pendingOrders: [] as Array<Record<string, unknown>>,
    executingOrders: [] as Array<Record<string, unknown>>,
    currentOsId: null as string | null,
    currentOsProblemas: '',
    currentOsNumeroOs: '',
    historicoBusca: '',
    historicoPage: 1,
    historicoPerPage: 20,
    historicoSortBy: 'data_hora',
    historicoSortDir: 'desc',
    dataInicial: '',
    dataFinal: '',
    listsLoaded: false,
    cameraBusca: '',
    cameraOptions: [] as Array<Record<string, unknown>>,
    selectedHistoricoIds: new Set<string>(),
    selectedHistoricoRows: {} as Record<string, unknown>,
    currentPagination: {} as Record<string, unknown>,
    defaultProcedimentoId: '',
    _fetching: false,
    _fetchQueued: false,
    _fetchForce: false,
    _abortController: null as AbortController | null
  };

  function getApiBase() {
    return window.APP_API_BASE;
  }

  function renderCameras(cameras: Array<Record<string, unknown>>) {
    state.cameraOptions = Array.isArray(cameras) ? cameras : [];
    const selectIds = ['equipamento_id', 'equipamento_id_os'];
    const options = (cameras || []).map((camera) => {
      const localName = (camera.local_nome as string) || (camera.descricao as string) || `EQUIPAMENTO ${camera.id}`;
      const tipoLabel = camera.tipo_equipamento_nome ? ` [${camera.tipo_equipamento_nome}]` : '';
      const manutBadge = camera.em_manutencao ? ' (Em manutenção)' : '';
      const label = camera.ip ? `${localName} - ${camera.ip}${tipoLabel}${manutBadge}` : `${localName}${tipoLabel}${manutBadge}`;
      return `<option value="${escapeHtml(camera.id)}"${camera.em_manutencao ? ' data-em-manutencao="1"' : ''}>${escapeHtml(label)}</option>`;
    }).join('');

    selectIds.forEach((selectId) => {
      const select = document.getElementById(selectId) as HTMLSelectElement | null;
      if (!select) return;
      // Lista vazia nao apaga opcoes ja carregadas (mesma protecao aplicada
      // aos selects de status/procedimento em fetchDados).
      if (!options && select.options.length > 1) return;
      // Preserva a selecao atual: reconstruir o innerHTML sem isso fazia
      // qualquer fetchDados posterior apagar a camera vinda da OS selecionada
      // (e tambem a selecao manual, disparada via change -> debounce).
      const currentValue = select.value;
      select.innerHTML = '<option value="">Selecione uma câmera...</option>' + options;
      if (currentValue && Array.from(select.options).some((option) => option.value === currentValue)) {
        select.value = currentValue;
      }
    });
  }

  async function ensureMaintenanceListsLoaded(force = false) {
    if (!force && hasSelectableOptions('procedimento_id') && hasSelectableOptions('status_id') && hasSelectableOptions('status_id_os')) {
      return;
    }

    // Controller proprio: nao abortar o fetchDados em andamento.
    const controller = new AbortController();

    const params = new URLSearchParams();
    params.set('page_num', '1');
    params.set('per_page', '10');
    params.set('include_lists', '1');

    const response = await fetchWithTimeout(`${getApiBase()}api_manutencao_cameras&${params.toString()}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error('Falha ao carregar listas de manutenção.');
    }
    const payload = await response.json() as ApiResponse<Record<string, unknown>>;
    if (!payload.success) {
      throw new Error(payload.error || 'Falha ao carregar listas de manutenção.');
    }

    const data = (payload.data || {}) as Record<string, unknown>;
    if (Array.isArray(data.procedimento_options) && data.procedimento_options.length > 0) {
      renderSelectOptions('procedimento_id', data.procedimento_options as Array<Record<string, unknown>>, 'Selecione...');
    }
    if (Array.isArray(data.status_options) && data.status_options.length > 0) {
      renderSelectOptions('status_id', data.status_options as Array<Record<string, unknown>>, 'Manter status atual');
      renderSelectOptions('status_id_os', data.status_options as Array<Record<string, unknown>>, 'Manter status atual');
    }
    state.defaultProcedimentoId = String((data as any)?.defaults?.procedimento_id || state.defaultProcedimentoId || '');
    state.listsLoaded = true;
  }

  async function loadCameraOptions(term = '') {
    const select = document.getElementById('equipamento_id') as HTMLSelectElement | null;
    const selectOs = document.getElementById('equipamento_id_os') as HTMLSelectElement | null;
    if (!select) return;
    select.innerHTML = '<option value="">Carregando câmeras...</option>';
    if (selectOs) {
      selectOs.innerHTML = '<option value="">Carregando câmeras...</option>';
    }

    try {
      const qs = new URLSearchParams();
      qs.set('page_num', '1');
      qs.set('per_page', '50');
      qs.set('excluir_manutencao', '1');
      if (term) qs.set('busca', term);

      const response = await fetchWithTimeout(`${getApiBase()}api_cameras&${qs.toString()}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!response.ok) {
        throw new Error('Erro ao carregar cameras');
      }
      const payload = await response.json() as ApiResponse<Array<Record<string, unknown>>>;
      if (!payload.success) {
        throw new Error(payload.error || 'Erro ao carregar cameras');
      }

      const list = Array.isArray(payload.data) ? payload.data : [];
      renderCameras(list);

      if (state.cameraSelecionada) {
        const equipamentoSelect = document.getElementById('equipamento_id') as HTMLSelectElement | null;
        const equipamentoOsSelect = document.getElementById('equipamento_id_os') as HTMLSelectElement | null;
        ensureSelectOption(equipamentoSelect, String(state.cameraSelecionada), `Câmera ${state.cameraSelecionada}`);
        ensureSelectOption(equipamentoOsSelect, String(state.cameraSelecionada), `Câmera ${state.cameraSelecionada}`);
      }
    } catch (e) {
      console.error('Erro ao carregar cameras:', e);
      select.innerHTML = '<option value="">Erro ao carregar cameras</option>';
      if (selectOs) selectOs.innerHTML = '<option value="">Erro ao carregar cameras</option>';
    }
  }

  /**
   * Busca da camera na criacao da Ordem de Servico.
   *
   * Dois filtros independentes, no mesmo padrao da tela de alarmes:
   *   - Nome/Local -> api_cameras?nome= (busca parcial em local/modelo/secretaria)
   *   - IP         -> api_cameras?ip= (exato quando e um IP valido, prefixo caso contrario)
   * Com 1 resultado a camera ja e selecionada (preenchendo local/endereco);
   * com nenhum, avisa o usuario. Sem filtro, recarrega a lista recente.
   */
  async function buscarCameraOs(): Promise<void> {
    const ip = (document.getElementById('filtroIpCamera') as HTMLInputElement | null)?.value.trim() || '';
    const nome = (document.getElementById('filtroLocalCamera') as HTMLInputElement | null)?.value.trim() || '';

    if (!ip && !nome) {
      try { await loadCameraOptions(''); } catch (error) { showMessage('danger', 'Erro ao carregar cameras: ' + (error as Error).message); }
      return;
    }

    clearMessage();
    state.cameraBusca = '';
    const select = document.getElementById('equipamento_id_os') as HTMLSelectElement | null;
    if (!select) return;
    select.innerHTML = '<option value="">Buscando cameras...</option>';

    try {
      const qs = new URLSearchParams();
      qs.set('page_num', '1');
      qs.set('per_page', '50');
      qs.set('excluir_manutencao', '1');
      if (ip) qs.set('ip', ip);
      if (nome) qs.set('nome', nome);

      const response = await fetchWithTimeout(`${getApiBase()}api_cameras&${qs.toString()}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!response.ok) throw new Error('Erro ao buscar cameras');
      const payload = await response.json() as ApiResponse<Array<Record<string, unknown>>>;
      if (!payload.success) throw new Error(payload.error || 'Erro ao buscar cameras');

      const list = Array.isArray(payload.data) ? payload.data : [];
      renderCameras(list);

      if (list.length === 0) {
        showMessage('warning', nome
          ? 'Nenhuma camera encontrada para o nome/local informado.'
          : 'Nenhuma camera encontrada para o IP informado.');
      } else if (list.length === 1) {
        const selectId = String((list[0] as Record<string, unknown>).id);
        select.value = selectId;
        select.dispatchEvent(new Event('change'));
      }
    } catch (e) {
      console.error('Erro ao buscar cameras:', e);
      select.innerHTML = '<option value="">Erro ao carregar cameras</option>';
      showMessage('danger', 'Erro ao buscar cameras: ' + (e as Error).message);
    }
  }

  function renderHistorico(historico: Array<Record<string, unknown>>, pagination: Record<string, unknown>) {
    const tbody = document.getElementById('historicoManutencaoBody');
    const resumo = document.getElementById('resumoHistorico');
    if (!tbody || !resumo) return;

    state.historico = Array.isArray(historico) ? historico : [];
    state.currentPagination = pagination || {};
    const total = Number((pagination as any)?.total || 0);
    const page = Number((pagination as any)?.page || state.historicoPage);
    const totalPages = Number((pagination as any)?.total_pages || 1);
    resumo.textContent = `Total: ${total} | Pagina ${page} de ${totalPages}`;

    if (state.historico.length === 0) {
      tbody.innerHTML = '<tr><td colspan="15" class="text-center text-muted py-4">Nenhuma manutenção registrada.</td></tr>';
      updateSelectedCount(state.selectedHistoricoIds);
      updateSelectAllCheckbox(state.selectedHistoricoIds, state.historico);
      return;
    }

    tbody.innerHTML = state.historico.map((item) => {
      const itemId = String(item.id || '');
      const selected = state.selectedHistoricoIds.has(itemId);
      const dateValue = item.data_execucao || item.data_hora || item.created_at;
      return `
      <tr>
        <td class="align-middle text-center">
          <input type="checkbox" class="form-check-input historico-select-checkbox" data-id="${escapeHtml(itemId)}" ${selected ? 'checked' : ''}>
        </td>
        <td>${escapeHtml(item.numero_os || '-')}</td>
        <td><small>${escapeHtml(toDateOnlyBr(dateValue))}</small></td>
        <td><small>${escapeHtml(toTimeOnlyBr(dateValue))}</small></td>
        <td>
          <strong>${escapeHtml(item.tipo_equipamento_nome || '-')}</strong>
          ${item.camera_nome ? `<br><small class="text-muted">${escapeHtml(item.camera_nome as string)}</small>` : ''}
        </td>
        <td>${escapeHtml(item.ip || '-')}</td>
        <td>${escapeHtml(item.modelo_nome || '-')}</td>
        <td>${escapeHtml(item.local_servico || '-')}</td>
        <td>${escapeHtml(item.endereco_servico || '-')}</td>
        <td>${escapeHtml(item.procedimento_nome || '-')}</td>
        <td>${escapeHtml(item.status_nome || '-')}</td>
        <td>${escapeHtml(item.tecnico || '-')}</td>
        <td class="td-min-320">${escapeHtml(item.descricao || '-')}</td>
        <td>${escapeHtml(item.pecas_previstas || '-')}</td>
        <td>${escapeHtml(item.usuario_nome || 'Sistema')}</td>
      </tr>
    `;
    }).join('');

    updateSelectedCount(state.selectedHistoricoIds);
    updateSelectAllCheckbox(state.selectedHistoricoIds, state.historico);
  }

  function renderPendingOrders(orders: Array<Record<string, unknown>>) {
    const tbody = document.getElementById('ordensCadastradasBody');
    if (!tbody) return;
    state.pendingOrders = Array.isArray(orders) ? orders : [];

    if (state.pendingOrders.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Nenhuma ordem de serviço cadastrada.</td></tr>';
      return;
    }

    tbody.innerHTML = state.pendingOrders.map((item) => {
      const itemId = String(item.id || '');
      return `
      <tr>
        <td>${escapeHtml(item.numero_os || '-')}</td>
        <td>
          ${escapeHtml(item.tipo_equipamento_nome || '-')}
          ${item.camera_nome ? `<br><small class="text-muted">${escapeHtml(item.camera_nome as string)}</small>` : ''}
        </td>
        <td>${escapeHtml(item.ip || '-')}</td>
        <td>${escapeHtml(toBrDate(item.data_hora || item.created_at))}</td>
        <td>${escapeHtml(item.problemas || '-')}</td>
        <td>
          <button type="button" class="btn btn-sm btn-outline-primary btn-start-os" data-id="${escapeHtml(itemId)}">
            <i class="fas fa-play me-1"></i>Iniciar execução
          </button>
        </td>
      </tr>
    `;
    }).join('');
  }

  function renderExecutingOrders(orders: Array<Record<string, unknown>>) {
    const tbody = document.getElementById('ordensExecutandoBody');
    if (!tbody) return;
    state.executingOrders = Array.isArray(orders) ? orders : [];

    if (state.executingOrders.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Nenhuma ordem de serviço em execução.</td></tr>';
      return;
    }

    tbody.innerHTML = state.executingOrders.map((item) => {
      const itemId = String(item.id || '');
      return `
      <tr>
        <td>${escapeHtml(item.numero_os || '-')}</td>
        <td>
          ${escapeHtml(item.tipo_equipamento_nome || '-')}
          ${item.camera_nome ? `<br><small class="text-muted">${escapeHtml(item.camera_nome as string)}</small>` : ''}
        </td>
        <td>${escapeHtml(item.ip || '-')}</td>
        <td>${escapeHtml(toBrDate(item.data_hora || item.created_at))}</td>
        <td>${escapeHtml(item.problemas || '-')}</td>
        <td>
          <div class="d-flex gap-1 flex-wrap">
            <button type="button" class="btn btn-sm btn-outline-success btn-finalizar-os" data-id="${escapeHtml(itemId)}">
              <i class="fas fa-flag-checkered me-1"></i>Finalizar
            </button>
            <button type="button" class="btn btn-sm btn-outline-warning btn-return-os" data-id="${escapeHtml(itemId)}" title="Retirar da execução e voltar para as ordens cadastradas">
              <i class="fas fa-undo me-1"></i>Retornar
            </button>
          </div>
        </td>
      </tr>
    `;
    }).join('');
  }

  async function selectOrdemServico(osId: string) {
    const ordem = state.executingOrders.find((item) => String(item.id || '') === osId);
    if (!ordem) return;
    // Falha ao carregar procedimento/status nao pode impedir preencher a OS:
    // a camera dela ja vem vinculada e deve ser selecionada automaticamente.
    try { await ensureMaintenanceListsLoaded(); } catch { /* listas sao secundarias */ }
    state.currentOsId = osId;
    state.currentOsProblemas = (ordem.problemas as string) || '';
    state.currentOsNumeroOs = (ordem.numero_os as string) || '';
    state.cameraSelecionada = String(ordem.equipamento_id || '');

    const equipamentoSelect = document.getElementById('equipamento_id') as HTMLSelectElement | null;
    const equipamentoOsSelect = document.getElementById('equipamento_id_os') as HTMLSelectElement | null;
    const cameraLabel = (ordem.camera_nome as string) || `Câmera ${state.cameraSelecionada}`;
    ensureSelectOption(equipamentoSelect, state.cameraSelecionada, cameraLabel);
    ensureSelectOption(equipamentoOsSelect, state.cameraSelecionada, cameraLabel);

    (document.getElementById('os_id') as HTMLInputElement).value = state.currentOsId;
    const cameraIpEl = document.getElementById('camera_ip') as HTMLInputElement | null;
    if (cameraIpEl) cameraIpEl.value = (ordem.ip as string) || '';
    (document.getElementById('numero_os') as HTMLInputElement).value = state.currentOsNumeroOs;
    (document.getElementById('local_servico') as HTMLInputElement).value = (ordem.local_servico as string) || '';
    (document.getElementById('endereco_servico') as HTMLInputElement).value = (ordem.endereco_servico as string) || '';
    document.getElementById('ordemNumeroOs')!.textContent = state.currentOsNumeroOs || '-';
    document.getElementById('ordemProblemas')!.textContent = state.currentOsProblemas;
    document.getElementById('ordemSelecionadaContainer')!.classList.remove('d-none');
    document.getElementById('btnLimparSelecaoOs')!.classList.remove('d-none');
    (document.getElementById('data_hora') as HTMLInputElement).value = toDateTimeLocalNow();
    const procedimentoSelect = document.getElementById('procedimento_id') as HTMLSelectElement | null;
    const procedimentoToSet = String((ordem as any).procedimento_id || state.defaultProcedimentoId || '');
    if (procedimentoSelect && procedimentoToSet) {
      procedimentoSelect.value = procedimentoToSet;
      procedimentoSelect.classList.add('auto-filled-highlight');
      window.setTimeout(() => { procedimentoSelect.classList.remove('auto-filled-highlight'); }, 1400);
    }
    const statusSelect = document.getElementById('status_id') as HTMLSelectElement | null;
    const statusToSet = String((ordem as any).status_id || '');
    if (statusSelect && statusToSet) {
      statusSelect.value = statusToSet;
    }
    (document.querySelector('#formManutencaoCamera button[type="submit"]') as HTMLElement).textContent = 'Finalizar Ordem de Serviço';
    // Selecionar uma OS (nova) reexibe o submit e recolhe o Finalizar pos-os.
    document.getElementById('btnSalvarManutencao')?.classList.remove('d-none');
    document.getElementById('btnFinalizarManutencao')?.classList.add('d-none');
    // O formulario fica abaixo das tabelas: rola ate ele para a camera
    // selecionada automaticamente ficar visivel.
    document.getElementById('formManutencaoCamera')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }

  async function iniciarExecucaoOs(osId: string) {
    const ordem = state.pendingOrders.find((item) => String(item.id || '') === osId);
    if (!ordem) return;

    clearMessage();
    const csrfToken = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.getAttribute('content') || (window as any).CSRF_TOKEN || '';

    const payload = {
      action: 'start_os',
      os_id: String(ordem.id || '').trim(),
      equipamento_id: String(ordem.equipamento_id || '').trim()
    };

    try {
      const response = await fetchWithTimeout(`${getApiBase()}api_manutencao_cameras`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
          Accept: 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('Falha ao iniciar execução da OS.');
      const result = await response.json() as ApiResponse<unknown>;
      if (!result.success) throw new Error(result.error || 'Falha ao iniciar execução da OS.');

      showMessage('success', result.message || 'Ordem de serviço em execução.');
      state.cameraSelecionada = '';
      await fetchDados({ force: true });
    } catch (error) {
      handleApiError(error, 'Erro ao iniciar execução da OS.');
    }
  }

  // Retira a OS da execução e a devolve para as ordens cadastradas (pendentes),
  // para um inicio de execucao feito por engano poder ser desfeito.
  async function retornarExecucaoOs(osId: string) {
    const ordem = state.executingOrders.find((item) => String(item.id || '') === osId);
    if (!ordem) return;

    clearMessage();
    const csrfToken = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.getAttribute('content') || (window as any).CSRF_TOKEN || '';
    const payload = {
      action: 'return_os',
      os_id: String(ordem.id || '').trim(),
      equipamento_id: String(ordem.equipamento_id || '').trim()
    };

    try {
      const response = await fetchWithTimeout(`${getApiBase()}api_manutencao_cameras`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
          Accept: 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('Falha ao retornar ordem de serviço.');
      const result = await response.json() as ApiResponse<unknown>;
      if (!result.success) throw new Error(result.error || 'Falha ao retornar ordem de serviço.');

      if (state.currentOsId === osId) clearOrdemSelecao();
      showMessage('success', result.message || 'Ordem de serviço retornada para as ordens cadastradas.');
      await fetchDados({ force: true });
    } catch (error) {
      handleApiError(error, 'Erro ao retornar ordem de serviço.');
    }
  }

  async function confirmarRetornoExecucaoOs(osId: string) {
    const ordem = state.executingOrders.find((item) => String(item.id || '') === osId);
    if (!ordem) return;

    const numero = escapeHtml((ordem.numero_os as string) || `OS ${ordem.id}`);
    const nome = escapeHtml((ordem.camera_nome as string) || '');
    const executar = () => { void retornarExecucaoOs(osId); };

    if (typeof window.showConfirm === 'function') {
      window.showConfirm(
        'Retornar OS para as cadastradas?',
        `<p>Retirar a ordem <strong>${numero}</strong>${nome ? ' (' + nome + ')' : ''} da execução e devolvê-la para a lista de ordens cadastradas?</p>`,
        'Sim, retornar'
      ).then((confirmed: boolean) => { if (confirmed) executar(); });
    } else {
      executar();
    }
  }

  function clearOrdemSelecao() {
    state.currentOsId = null;
    state.currentOsProblemas = '';
    state.currentOsNumeroOs = '';
    state.cameraSelecionada = '';
    (document.getElementById('os_id') as HTMLInputElement).value = '';
    (document.getElementById('equipamento_id') as HTMLSelectElement).value = '';
    const cameraIpEl = document.getElementById('camera_ip') as HTMLInputElement | null;
    if (cameraIpEl) cameraIpEl.value = '';
    (document.getElementById('numero_os') as HTMLInputElement).value = '';
    document.getElementById('ordemNumeroOs')!.textContent = '';
    document.getElementById('ordemProblemas')!.textContent = '';
    document.getElementById('ordemSelecionadaContainer')!.classList.add('d-none');
    document.getElementById('btnLimparSelecaoOs')!.classList.add('d-none');
    (document.getElementById('formManutencaoCamera') as HTMLFormElement).reset();
    (document.getElementById('data_hora') as HTMLInputElement).value = toDateTimeLocalNow();
    (document.querySelector('#formManutencaoCamera button[type="submit"]') as HTMLElement).textContent = 'Registrar Manutenção';
    const btnSalvarLimpar = document.getElementById('btnSalvarManutencao') as HTMLButtonElement | null;
    if (btnSalvarLimpar) { btnSalvarLimpar.disabled = false; btnSalvarLimpar.classList.remove('d-none'); }
    const btnFinalizar = document.getElementById('btnFinalizarManutencao');
    if (btnFinalizar) btnFinalizar.classList.add('d-none');
    const secaoAnexos = document.getElementById('secaoAnexosManutencao');
    if (secaoAnexos) {
      secaoAnexos.classList.add('d-none');
      secaoAnexos.classList.remove('anexos-section-visible');
      const listEl = secaoAnexos.querySelector('.anexos-list');
      if (listEl) {
        listEl.innerHTML = '';
        listEl.removeAttribute('data-manutencao-camera-id');
      }
    }
    clearMessage();
  }

  async function fetchDados(options?: { force?: boolean }) {
    if (state._fetching) {
      // Recarga pedida durante outra em andamento (ex.: logo apos iniciar
      // uma OS): agenda uma nova em vez de descartar — descartar deixava
      // as listas desatualizadas (a OS nao saia das pendentes).
      state._fetchQueued = true;
      state._fetchForce = state._fetchForce || !!options?.force;
      return;
    }
    state._fetching = true;

    if (state._abortController) {
      state._abortController.abort();
    }
    state._abortController = new AbortController();

    try {
      const params = new URLSearchParams();
      params.set('page_num', String(state.historicoPage));
      params.set('per_page', String(state.historicoPerPage));
      if (state.cameraSelecionada) params.set('equipamento_id', String(state.cameraSelecionada));
      if (state.historicoBusca) params.set('busca', state.historicoBusca);
      if (state.dataInicial) params.set('data_inicial', state.dataInicial);
      if (state.dataFinal) params.set('data_final', state.dataFinal);
      params.set('include_lists', state.listsLoaded ? '0' : '1');
      params.set('sort_by', state.historicoSortBy);
      params.set('sort_dir', state.historicoSortDir);
      params.set('_t', String(Date.now()));
      // Apos mutacoes (iniciar/finalizar/criar OS) o GET ignora cache do
      // servidor, que voltaria com as listas de antes do POST.
      if (options?.force) params.set('nocache', '1');

      const response = await fetchWithTimeout(`${getApiBase()}api_manutencao_cameras&${params.toString()}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        signal: state._abortController!.signal
      });

      if (!response.ok) throw new Error('Falha ao carregar dados de manutenção.');
      const payload = await response.json() as ApiResponse<Record<string, unknown>>;
      if (!payload.success) throw new Error(payload.error || 'Falha ao carregar dados de manutenção.');

      const data = (payload.data || {}) as Record<string, unknown>;
      if (Array.isArray(data.cameras)) renderCameras(data.cameras as Array<Record<string, unknown>>);
      if (Array.isArray(data.procedimento_options) && data.procedimento_options.length > 0) renderSelectOptions('procedimento_id', data.procedimento_options as Array<Record<string, unknown>>, 'Selecione...');
      if (Array.isArray(data.status_options) && data.status_options.length > 0) {
        renderSelectOptions('status_id', data.status_options as Array<Record<string, unknown>>, 'Manter status atual');
        renderSelectOptions('status_id_os', data.status_options as Array<Record<string, unknown>>, 'Manter status atual');
      }
      state.defaultProcedimentoId = String((data as any)?.defaults?.procedimento_id || state.defaultProcedimentoId || '');
      if ((Array.isArray(data.procedimento_options) && data.procedimento_options.length > 0) || (Array.isArray(data.status_options) && data.status_options.length > 0)) state.listsLoaded = true;

      const cameraToSet = state.cameraSelecionada || (document.getElementById('equipamento_id') as HTMLSelectElement)?.value || '';
      if (cameraToSet) {
        (document.getElementById('equipamento_id') as HTMLSelectElement).value = cameraToSet;
        (document.getElementById('equipamento_id_os') as HTMLSelectElement).value = cameraToSet;
      }

      renderPendingOrders(data.pending_orders as Array<Record<string, unknown>> || []);
      renderExecutingOrders(data.executing_orders as Array<Record<string, unknown>> || []);
      renderHistorico(data.historico as Array<Record<string, unknown>> || [], (data.pagination || {}) as Record<string, unknown>);
      renderPaginacao((data.pagination || {}) as Record<string, unknown>, (page: number) => { state.historicoPage = page; fetchDados(); });
      renderSortIndicators(state.historicoSortBy, state.historicoSortDir);
      setupHistoricoDualScroll();
    } catch (error) {
      console.error(error);
    } finally {
      state._fetching = false;
      if (state._fetchQueued) {
        const force = state._fetchForce;
        state._fetchQueued = false;
        state._fetchForce = false;
        void fetchDados({ force });
      }
    }
  }

  async function fetchHistoricoCompleto() {
    const allRows: Array<Record<string, unknown>> = [];
    const perPage = 100;
    let page = 1;
    let totalPages = 1;

    do {
      const params = new URLSearchParams();
      params.set('page_num', String(page));
      params.set('per_page', String(perPage));
      if (state.cameraSelecionada) params.set('equipamento_id', String(state.cameraSelecionada));
      if (state.historicoBusca) params.set('busca', state.historicoBusca);
      if (state.dataInicial) params.set('data_inicial', state.dataInicial);
      if (state.dataFinal) params.set('data_final', state.dataFinal);
      params.set('include_lists', '0');
      params.set('sort_by', state.historicoSortBy);
      params.set('sort_dir', state.historicoSortDir);
      params.set('_t', String(Date.now()));

      const response = await fetchWithTimeout(`${getApiBase()}api_manutencao_cameras&${params.toString()}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!response.ok) throw new Error('Falha ao carregar histórico completo.');
      const payload = await response.json() as ApiResponse<Record<string, unknown>>;
      if (!payload.success) throw new Error(payload.error || 'Falha ao carregar histórico completo.');
      const data = (payload.data || {}) as Record<string, unknown>;
      const rows = Array.isArray(data.historico) ? data.historico as Array<Record<string, unknown>> : [];
      allRows.push(...rows);
      const pagination = (data.pagination || {}) as Record<string, unknown>;
      totalPages = Number((pagination as any).total_pages || 1);
      page += 1;
    } while (page <= totalPages);

    return allRows;
  }

  function getSelectedOrAllHistoricoRows() {
    const selectedRows = Object.values(state.selectedHistoricoRows || {});
    return selectedRows.length > 0 ? selectedRows : null;
  }

  async function exportarCsvHistorico() {
    let rows = getSelectedOrAllHistoricoRows();
    if (!rows) rows = await fetchHistoricoCompleto();
    if (rows.length === 0) { showMessage('warning', 'Não há dados no histórico para exportar.'); return; }

    let csv = 'Data/Hora;OS;Tipo;Câmera;IP;Série;Modelo;Local Serviço;Endereço Serviço;Procedimento;Status;Técnico;Descrição;Peças;Usuário\n';
    rows.forEach((r: unknown) => {
      const item = r as Record<string, unknown>;
      csv += [
        csvEscape(toBrDate(item.data_execucao || item.data_hora || item.created_at)),
        csvEscape(item.numero_os || ''),
        csvEscape(item.tipo_equipamento_nome || ''),
        csvEscape(item.camera_nome || ''),
        csvEscape(item.ip || ''),
        csvEscape(item.numero_serie || ''),
        csvEscape(item.modelo_nome || ''),
        csvEscape(item.local_servico || ''),
        csvEscape(item.endereco_servico || ''),
        csvEscape(item.procedimento_nome || ''),
        csvEscape(item.status_nome || ''),
        csvEscape(item.tecnico || ''),
        csvEscape(item.descricao || ''),
        csvEscape(item.pecas_previstas || ''),
        csvEscape(item.usuario_nome || 'Sistema')
      ].join(';') + '\n';
    });

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `manutencao_cameras_${toIsoDateStamp()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showMessage('success', 'Exportação CSV iniciada.');
  }

  async function buscarAnexosRelatorio(manutencaoId: unknown): Promise<Array<Record<string, unknown>>> {
    try {
      const response = await fetchWithTimeout(`${getApiBase()}api_listar_anexos&manutencao_camera_id=${encodeURIComponent(String(manutencaoId || ''))}`, {
        headers: { 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'same-origin', cache: 'no-store'
      });
      if (!response.ok) return [];
      const res = await response.json() as ApiResponse<unknown>;
      if (!res.success) return [];
      const dados = (res as any).data;
      const lista = Array.isArray(dados) ? dados : (dados && Array.isArray(dados.data) ? dados.data : []);
      return lista as Array<Record<string, unknown>>;
    } catch {
      return [];
    }
  }

  async function exportarPdfHistorico() {
    let rows = getSelectedOrAllHistoricoRows();
    if (!rows) rows = await fetchHistoricoCompleto();
    if (rows.length === 0) { showMessage('warning', 'Não há dados no histórico para exportar.'); return; }

    // Abre a janela na hora (gesto do usuario) e busca as fotos em seguida.
    const printWindow = window.open('', '_blank');
    if (!printWindow) { showMessage('danger', 'Não foi possível abrir a janela de impressão. Verifique o bloqueador de pop-up.'); return; }

    const blocos: string[] = [];
    const campo = (rotulo: string, valor: unknown) => `<div class="campo"><span class="rotulo">${rotulo}</span>${escapeHtml(valor || '-')}</div>`;
    for (const r of rows) {
      const item = r as Record<string, unknown>;
      const anexos = await buscarAnexosRelatorio(item.id);
      const fotos = anexos.filter((a) => String(a.mime_type || '').indexOf('image/') === 0);
      const documentos = anexos.filter((a) => String(a.mime_type || '').indexOf('image/') !== 0);
      const fotosHtml = fotos.length
        ? `<div class="fotos">${fotos.map((a) => `<figure><img src="${escapeHtml(String((a.thumbnails as any)?.medium || a.url || ''))}" alt="${escapeHtml(String(a.nome_original || ''))}"><figcaption>${escapeHtml(String(a.nome_original || ''))}</figcaption></figure>`).join('')}</div>`
        : '';
      const docsHtml = documentos.length
        ? `<div class="docs"><span class="rotulo">Anexos</span>${documentos.map((a) => escapeHtml(String(a.nome_original || 'arquivo'))).join(' · ')}</div>`
        : '';
      const semAnexoHtml = !fotos.length && !documentos.length
        ? '<div class="sem-foto">Sem fotos anexadas a esta OS.</div>'
        : '';
      blocos.push(`
        <section class="os-bloco">
          <div class="os-head">
            <span class="os-numero">${escapeHtml(item.numero_os || ('OS ' + (item.id || '-')))}</span>
            <span class="os-data">${escapeHtml(toBrDate(item.data_execucao || item.data_hora || item.created_at))} · ${escapeHtml(item.status_nome || '-')}</span>
          </div>
          <div class="campos">
            ${campo('Tipo', item.tipo_equipamento_nome)}
            ${campo('Câmera', item.camera_nome)}
            ${campo('IP', item.ip)}
            ${campo('Modelo', item.modelo_nome)}
            ${campo('Local', item.local_servico)}
            ${campo('Endereço', item.endereco_servico)}
            ${campo('Procedimento', item.procedimento_nome)}
            ${campo('Técnico', item.tecnico)}
            ${campo('Usuário', item.usuario_nome || 'Sistema')}
          </div>
          ${item.problemas ? `<div class="texto-longo"><span class="rotulo">Problemas relatados</span>${escapeHtml(item.problemas as string)}</div>` : ''}
          <div class="texto-longo"><span class="rotulo">Descrição do serviço</span>${escapeHtml(item.descricao || '-')}</div>
          <div class="texto-longo"><span class="rotulo">Peças</span>${escapeHtml(item.pecas_previstas || '-')}</div>
          ${fotosHtml}${docsHtml}${semAnexoHtml}
        </section>`);
    }

    // CSP herdado da janela-mãe: o <style> precisa da nonce atual
    const cspNonce = (document.querySelector('script[nonce]') as HTMLScriptElement | null)?.nonce || '';
    const logoUrl = (window.BASE_URL || '/') + 'images/tela_fundo-640.webp';
    const reportHtml = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>Relatório Manutenção Câmeras</title>
  <style nonce="${cspNonce}">
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; font-size: 11px; color: #222222; margin: 0; }
    h1 { font-size: 14px; margin: 2px 0; color: #333333; }
    .meta { color: #555555; }
    .cabecalho { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #1f3a5f; padding-bottom: 10px; margin-bottom: 16px; }
    .cabecalho .logo { height: 52px; width: auto; }
    .cabecalho .orgao { font-size: 18px; font-weight: bold; color: #1f3a5f; }
    .os-bloco { border: 1px solid #bbbbbb; border-radius: 6px; padding: 10px 12px 12px; margin-bottom: 14px; break-inside: avoid; page-break-inside: avoid; }
    .os-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; border-bottom: 2px solid #333333; padding-bottom: 6px; margin-bottom: 8px; }
    .os-numero { font-size: 15px; font-weight: bold; }
    .os-data { color: #555555; white-space: nowrap; }
    .campos { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 18px; }
    .rotulo { display: block; font-size: 9px; font-weight: bold; text-transform: uppercase; color: #666666; }
    .texto-longo { margin-top: 8px; }
    .fotos { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .fotos figure { margin: 0; text-align: center; }
    .fotos img { width: 170px; height: 128px; object-fit: cover; border: 1px solid #cccccc; }
    .fotos figcaption { font-size: 9px; color: #555555; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
    .docs { margin-top: 8px; font-size: 10px; color: #444444; }
    .sem-foto { color: #888888; font-style: italic; margin-top: 8px; }
  </style>
</head>
<body>
  <div class="cabecalho">
    <img class="logo" src="${escapeHtml(logoUrl)}" alt="">
    <div>
      <div class="orgao">Guarda Municipal de Londrina</div>
      <h1>Relatório de Manutenção de Câmeras</h1>
      <div class="meta">Gerado em: ${escapeHtml(new Date().toLocaleString('pt-BR'))} | Total: ${rows.length} OS</div>
    </div>
  </div>
  ${blocos.join('')}
  <script>window.onload=function(){window.print();};<\/script>
</body>
</html>`;

    printWindow.document.open();
    printWindow.document.write(reportHtml);
    printWindow.document.close();
  }

  async function salvarOrdemServico(event: Event) {
    event.preventDefault();
    clearMessage();

    const form = document.getElementById('formCriarOs') as HTMLFormElement;
    const button = document.getElementById('btnSalvarOs') as HTMLButtonElement;
    const formData = new FormData(form);

    const payload: Record<string, string> = {
      action: 'create_os',
      equipamento_id: String(formData.get('equipamento_id_os') || '').trim(),
      data_hora: String(formData.get('data_hora_os') || '').trim(),
      numero_os: String(formData.get('numero_os_os') || '').trim(),
      local_servico: String(formData.get('local_servico_os') || '').trim(),
      endereco_servico: String(formData.get('endereco_servico_os') || '').trim(),
      status_id: String(formData.get('status_id_os') || '').trim(),
      problemas: String(formData.get('problemas') || '').trim()
    };

    if (!payload.equipamento_id) { showMessage('warning', 'Selecione uma câmera para criar a OS.'); return; }
    if (payload.problemas.length < 5) { showMessage('warning', 'Descreva os problemas na ordem de serviço.'); return; }

    const csrfToken = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.getAttribute('content') || (window as any).CSRF_TOKEN || '';

    try {
      button.disabled = true;
      button.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i>Criando...';

      const response = await fetchWithTimeout(`${getApiBase()}api_manutencao_cameras`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('Falha ao criar ordem de serviço.');
      const result = await response.json() as ApiResponse<unknown>;
      if (!result.success) throw new Error(result.error || 'Falha ao criar ordem de serviço.');

      showMessage('success', result.message || 'Ordem de serviço cadastrada com sucesso.');
      form.reset();
      (document.getElementById('data_hora_os') as HTMLInputElement).value = toDateTimeLocalNow();
      state.historicoPage = 1;
      state.cameraSelecionada = '';
      await fetchDados({ force: true });
    } catch (error) {
      handleApiError(error, 'Erro ao cadastrar ordem de serviço.');
    } finally {
      button.disabled = false;
      button.innerHTML = '<i class="fas fa-save me-1"></i>Criar Ordem de Serviço';
    }
  }

  async function salvarManutencao(event: Event) {
    event.preventDefault();
    clearMessage();

    if (!state.currentOsId) { showMessage('warning', 'Selecione uma ordem de serviço em execução para finalizar.'); return; }

    const form = document.getElementById('formManutencaoCamera') as HTMLFormElement;
    const button = document.getElementById('btnSalvarManutencao') as HTMLButtonElement;
    const formData = new FormData(form);

    const payload: Record<string, string> = {
      action: 'finalize_os',
      os_id: String(formData.get('os_id') || '').trim(),
      equipamento_id: String(formData.get('equipamento_id') || '').trim(),
      data_hora: String(formData.get('data_hora') || '').trim(),
      procedimento_id: String(formData.get('procedimento_id') || '').trim(),
      status_id: String(formData.get('status_id') || '').trim(),
      tecnico: String(formData.get('tecnico') || '').trim(),
      numero_os: String(formData.get('numero_os') || '').trim(),
      local_servico: String(formData.get('local_servico') || '').trim(),
      endereco_servico: String(formData.get('endereco_servico') || '').trim(),
      pecas_previstas: String(formData.get('pecas_previstas') || '').trim(),
      descricao: String(formData.get('descricao') || '').trim()
    };

    if (!payload.equipamento_id) { showMessage('warning', 'Selecione uma câmera.'); return; }
    if (payload.descricao.length < 5) { showMessage('warning', 'Descrição precisa ter ao menos 5 caracteres.'); return; }

    const csrfToken = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.getAttribute('content') || (window as any).CSRF_TOKEN || '';

    let osFinalizada = false;
    try {
      button.disabled = true;
      button.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i>Salvando...';

      const response = await fetchWithTimeout(`${getApiBase()}api_manutencao_cameras`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('Falha ao registrar manutenção.');
      const result = await response.json() as ApiResponse<unknown>;
      if (!result.success) throw new Error(result.error || 'Falha ao registrar manutenção.');

      showMessage('success', result.message || 'Manutenção registrada com sucesso.');
      // Apos finalizar, o submit sai de cena: clicar nele de novo reenviaria
      // a finalizacao e o servidor rejeitaria (OS ja realizada). Resta o
      // botao Finalizar, que limpa o formulario ao concluir as fotos.
      osFinalizada = true;
      const manutencaoId = (document.getElementById('os_id') as HTMLInputElement).value;
      if (manutencaoId) {
        const secao = document.getElementById('secaoAnexosManutencao');
        const listEl = secao && secao.querySelector('.anexos-list');
        if (listEl) {
          listEl.setAttribute('data-manutencao-camera-id', manutencaoId);
          secao.classList.remove('d-none');
          secao.classList.add('anexos-section-visible');
          if (typeof window.initAnexoSection === 'function') window.initAnexoSection(secao);
          secao.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
      document.getElementById('btnFinalizarManutencao')!.classList.remove('d-none');
      state.historicoPage = 1;
      state.cameraSelecionada = '';
      await fetchDados({ force: true });
    } catch (error) {
      handleApiError(error, 'Erro ao registrar manutenção.');
    } finally {
      button.disabled = false;
      if (osFinalizada) {
        button.classList.add('d-none');
      } else {
        button.innerHTML = '<i class="fas fa-save me-1"></i>Registrar Manutenção';
      }
    }
  }

  function bindEvents() {
    (document.getElementById('formCriarOs') as HTMLFormElement | null)?.addEventListener('submit', salvarOrdemServico);
    (document.getElementById('formManutencaoCamera') as HTMLFormElement).addEventListener('submit', salvarManutencao);

    // Busca da camera na OS: dois filtros (Nome/Local e IP) e Enter em
    // qualquer um deles dispara a busca, como na tela de alarmes.
    (document.getElementById('btnBuscarCameraLista') as HTMLButtonElement | null)?.addEventListener('click', () => {
      buscarCameraOs();
    });
    ['filtroLocalCamera', 'filtroIpCamera'].forEach((id) => {
      (document.getElementById(id) as HTMLInputElement | null)?.addEventListener('keydown', (event: KeyboardEvent) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          buscarCameraOs();
        }
      });
    });

    (document.getElementById('btnLimparFormulario') as HTMLButtonElement | null)?.addEventListener('click', () => {
      (document.getElementById('formManutencaoCamera') as HTMLFormElement).reset();
      (document.getElementById('data_hora') as HTMLInputElement).value = toDateTimeLocalNow();
      clearMessage();
      clearOrdemSelecao();
    });

    (document.getElementById('btnFinalizarManutencao') as HTMLButtonElement | null)?.addEventListener('click', () => clearOrdemSelecao());

    (document.getElementById('btnLimparOs') as HTMLButtonElement | null)?.addEventListener('click', () => {
      const form = document.getElementById('formCriarOs') as HTMLFormElement | null;
      if (!form) return;
      form.reset();
      (document.getElementById('data_hora_os') as HTMLInputElement).value = toDateTimeLocalNow();
      clearMessage();
    });

    const equipamentoOsSelect = document.getElementById('equipamento_id_os') as HTMLSelectElement | null;
    const localServicoOsEl = document.getElementById('local_servico_os') as HTMLInputElement | null;
    const enderecoServicoOsEl = document.getElementById('endereco_servico_os') as HTMLInputElement | null;
    equipamentoOsSelect?.addEventListener('change', () => {
      const cameraId = String(equipamentoOsSelect.value || '');
      const camera = state.cameraOptions.find((item) => String(item.id || '') === cameraId);
      if (camera && (camera as any)?.em_manutencao) {
        const nome = (camera as any).local_nome || (camera as any).descricao || `ID ${camera.id}`;
        const modal = new (window as any).bootstrap.Modal(document.getElementById('modalManutencaoAtiva'));
        document.getElementById('modalManutencaoNome')!.textContent = nome;
        document.getElementById('modalManutencaoOk')!.onclick = () => {
          modal.hide();
          equipamentoOsSelect.value = '';
          if (localServicoOsEl) localServicoOsEl.value = '';
          if (enderecoServicoOsEl) enderecoServicoOsEl.value = '';
        };
        modal.show();
        return;
      }
      if (localServicoOsEl) localServicoOsEl.value = (camera as any)?.local_nome || '';
      if (enderecoServicoOsEl) {
        const parts = [(camera as any)?.tipo_logradouro || '', (camera as any)?.local_logradouro || '', (camera as any)?.local_numero || ''].filter(Boolean);
        enderecoServicoOsEl.value = parts.join(' ');
      }
    });

    (document.getElementById('btnLimparSelecaoOs') as HTMLButtonElement | null)?.addEventListener('click', () => clearOrdemSelecao());

    (document.getElementById('btnFiltrarHistorico') as HTMLButtonElement | null)?.addEventListener('click', async () => {
      const cameraId = (document.getElementById('equipamento_id') as HTMLSelectElement).value;
      if (!cameraId) { showMessage('warning', 'Selecione uma câmera para filtrar o histórico.'); return; }
      state.cameraSelecionada = cameraId;
      state.historicoPage = 1;
      await fetchDados();
    });

    (document.getElementById('btnLimparFiltroHistorico') as HTMLButtonElement | null)?.addEventListener('click', async () => {
      state.cameraSelecionada = '';
      const selLimpar = document.getElementById('equipamento_id') as HTMLSelectElement | null;
      if (selLimpar) selLimpar.value = '';
      state.historicoBusca = '';
      state.dataInicial = '';
      state.dataFinal = '';
      (document.getElementById('filtroBuscaHistorico') as HTMLInputElement).value = '';
      (document.getElementById('dataInicial') as HTMLInputElement).value = '';
      (document.getElementById('dataFinal') as HTMLInputElement).value = '';
      state.historicoPage = 1;
      await fetchDados();
    });

    function readHistoricoFilters() {
      state.historicoBusca = String((document.getElementById('filtroBuscaHistorico') as HTMLInputElement).value || '').trim();
      state.dataInicial = (document.getElementById('dataInicial') as HTMLInputElement).value || '';
      state.dataFinal = (document.getElementById('dataFinal') as HTMLInputElement).value || '';
    }

    (document.getElementById('btnBuscarHistorico') as HTMLButtonElement | null)?.addEventListener('click', async () => {
      readHistoricoFilters();
      state.historicoPage = 1;
      await fetchDados();
    });

    (document.getElementById('filtroBuscaHistorico') as HTMLInputElement | null)?.addEventListener('keydown', async (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      readHistoricoFilters();
      state.historicoPage = 1;
      await fetchDados();
    });

    (document.getElementById('dataInicial') as HTMLInputElement | null)?.addEventListener('change', async () => {
      readHistoricoFilters();
      state.historicoPage = 1;
      await fetchDados();
    });

    (document.getElementById('dataFinal') as HTMLInputElement | null)?.addEventListener('change', async () => {
      readHistoricoFilters();
      state.historicoPage = 1;
      await fetchDados();
    });

    (document.getElementById('historicoPerPage') as HTMLSelectElement | null)?.addEventListener('change', async (event) => {
      const value = Number((event.target as HTMLSelectElement).value || 20);
      state.historicoPerPage = Number.isNaN(value) ? 20 : value;
      state.historicoPage = 1;
      await fetchDados();
    });

    (document.getElementById('btnExportarCsvHistorico') as HTMLButtonElement | null)?.addEventListener('click', async () => {
      try { await exportarCsvHistorico(); } catch (error) { console.error(error); showMessage('danger', (error as Error).message || 'Falha ao exportar CSV.'); }
    });

    (document.getElementById('btnSelecionarTodosHistorico') as HTMLButtonElement | null)?.addEventListener('click', () => {
      state.historico.forEach((item) => {
        const itemId = String(item.id || '');
        if (!itemId) return;
        state.selectedHistoricoIds.add(itemId);
        state.selectedHistoricoRows[itemId] = item;
      });
      renderHistorico(state.historico, state.currentPagination);
    });

    (document.getElementById('btnLimparSelecaoHistorico') as HTMLButtonElement | null)?.addEventListener('click', () => {
      state.selectedHistoricoIds.clear();
      state.selectedHistoricoRows = {};
      renderHistorico(state.historico, state.currentPagination);
    });

    (document.getElementById('selectAllHistorico') as HTMLInputElement | null)?.addEventListener('change', (event) => {
      const checked = (event.target as HTMLInputElement).checked;
      document.querySelectorAll('.historico-select-checkbox').forEach((checkbox) => {
        (checkbox as HTMLInputElement).checked = checked;
        const id = String((checkbox as HTMLElement).getAttribute('data-id') || '');
        const item = state.historico.find((row) => String(row.id || '') === id);
        if (!id) return;
        if (checked) { state.selectedHistoricoIds.add(id); if (item) state.selectedHistoricoRows[id] = item; }
        else { state.selectedHistoricoIds.delete(id); delete state.selectedHistoricoRows[id]; }
      });
      updateSelectedCount(state.selectedHistoricoIds);
      updateSelectAllCheckbox(state.selectedHistoricoIds, state.historico);
    });

    const historicoBody = document.getElementById('historicoManutencaoBody');
    if (historicoBody) {
      historicoBody.addEventListener('change', (event) => {
        const target = event.target as HTMLElement;
        if (!target.classList.contains('historico-select-checkbox')) return;
        const id = String(target.getAttribute('data-id') || '');
        if (!id) return;
        const item = state.historico.find((row) => String(row.id || '') === id);
        if ((target as HTMLInputElement).checked) {
          state.selectedHistoricoIds.add(id);
          if (item) state.selectedHistoricoRows[id] = item;
        } else {
          state.selectedHistoricoIds.delete(id);
          delete state.selectedHistoricoRows[id];
        }
        updateSelectedCount(state.selectedHistoricoIds);
        updateSelectAllCheckbox(state.selectedHistoricoIds, state.historico);
      });
    }

    const ordensCadastradasBody = document.getElementById('ordensCadastradasBody');
    if (ordensCadastradasBody) {
      ordensCadastradasBody.addEventListener('click', async (event) => {
        const target = (event.target as HTMLElement).closest('.btn-start-os');
        if (!target) return;
        const id = String(target.getAttribute('data-id') || '');
        if (!id) return;
        await iniciarExecucaoOs(id);
      });
    }

    const ordensExecutandoBody = document.getElementById('ordensExecutandoBody');
    if (ordensExecutandoBody) {
      ordensExecutandoBody.addEventListener('click', async (event) => {
        const targetReturn = (event.target as HTMLElement).closest('.btn-return-os');
        if (targetReturn) {
          const idReturn = String(targetReturn.getAttribute('data-id') || '');
          if (idReturn) await confirmarRetornoExecucaoOs(idReturn);
          return;
        }
        const target = (event.target as HTMLElement).closest('.btn-finalizar-os');
        if (!target) return;
        const id = String(target.getAttribute('data-id') || '');
        if (!id) return;
        await selectOrdemServico(id);
      });
    }

    (document.getElementById('btnExportarRapidoHistorico') as HTMLButtonElement | null)?.addEventListener('click', async () => {
      try { await exportarPdfHistorico(); } catch (error) { console.error(error); showMessage('danger', (error as Error).message || 'Falha ao exportar relatório.'); }
    });

    (document.getElementById('btnExportarPdfHistorico') as HTMLButtonElement | null)?.addEventListener('click', async () => {
      try { await exportarPdfHistorico(); } catch (error) { console.error(error); showMessage('danger', (error as Error).message || 'Falha ao exportar PDF.'); }
    });

    document.querySelector('.historico-table-wrap table thead')?.addEventListener('click', async (event) => {
      const button = (event.target as HTMLElement).closest('[data-sort]');
      if (!button) return;
      const sortKey = button.getAttribute('data-sort');
      if (!sortKey) return;
      state.historicoSortBy === sortKey
        ? (state.historicoSortDir = state.historicoSortDir === 'asc' ? 'desc' : 'asc')
        : (state.historicoSortBy = sortKey, state.historicoSortDir = 'asc');
      state.historicoPage = 1;
      await fetchDados();
    });
  }

  async function init() {
    if (!document.body.classList.contains('page-manutencao_cameras')) return;
    if (!document.body.classList.contains('page-manutencao_cameras')) return;
    (document.getElementById('data_hora') as HTMLInputElement).value = toDateTimeLocalNow();
    const dataHoraOs = document.getElementById('data_hora_os') as HTMLInputElement | null;
    if (dataHoraOs) dataHoraOs.value = toDateTimeLocalNow();
    bindEvents();

    try {
      await fetchDados();
    } catch (error) {
      console.error(error);
      showMessage('danger', (error as Error).message || 'Erro ao carregar dados da manutenção.');
      document.getElementById('historicoManutencaoBody')!.innerHTML = '<tr><td colspan="15" class="text-center text-danger py-4">Falha ao carregar histórico.</td></tr>';
    }
  }

  bindAppReady(init);
})();
export {};