export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      acesso_registro: {
        Row: {
          aparelho_id: string | null
          criado_em: string
          detalhe: string | null
          empresa_id: string
          id: string
          ok: boolean
          session_id: string | null
          tipo: string
          usuario_id: string | null
        }
        ComputedFields: never
        Insert: {
          aparelho_id?: string | null
          criado_em?: string
          detalhe?: string | null
          empresa_id: string
          id?: string
          ok: boolean
          session_id?: string | null
          tipo: string
          usuario_id?: string | null
        }
        Update: {
          aparelho_id?: string | null
          criado_em?: string
          detalhe?: string | null
          empresa_id?: string
          id?: string
          ok?: boolean
          session_id?: string | null
          tipo?: string
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "acesso_registro_aparelho_id_fkey"
            columns: ["aparelho_id"]
            isOneToOne: false
            referencedRelation: "aparelho"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acesso_registro_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "acesso_registro_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      administrador: {
        Row: {
          criado_em: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          user_id: string
        }
        Update: {
          criado_em?: string
          user_id?: string
        }
        Relationships: []
      }
      aparelho: {
        Row: {
          ativo: boolean
          criado_em: string
          criado_por: string | null
          desligado_em: string | null
          desligado_por: string | null
          empresa_id: string
          id: string
          liberado_por: string | null
          nome: string
          token_hash: string
          ultimo_uso: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          criado_em?: string
          criado_por?: string | null
          desligado_em?: string | null
          desligado_por?: string | null
          empresa_id: string
          id?: string
          liberado_por?: string | null
          nome: string
          token_hash: string
          ultimo_uso?: string | null
        }
        Update: {
          ativo?: boolean
          criado_em?: string
          criado_por?: string | null
          desligado_em?: string | null
          desligado_por?: string | null
          empresa_id?: string
          id?: string
          liberado_por?: string | null
          nome?: string
          token_hash?: string
          ultimo_uso?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "aparelho_desligado_por_fkey"
            columns: ["desligado_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aparelho_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aparelho_liberado_por_fkey"
            columns: ["liberado_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      aparelho_sessao: {
        Row: {
          aparelho_id: string
          conectado_em: string
          empresa_id: string
          gerente_id: string | null
          gestao_ate: string | null
          modo: string | null
          session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          aparelho_id: string
          conectado_em?: string
          empresa_id: string
          gerente_id?: string | null
          gestao_ate?: string | null
          modo?: string | null
          session_id: string
          user_id: string
        }
        Update: {
          aparelho_id?: string
          conectado_em?: string
          empresa_id?: string
          gerente_id?: string | null
          gestao_ate?: string | null
          modo?: string | null
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "aparelho_sessao_aparelho_id_fkey"
            columns: ["aparelho_id"]
            isOneToOne: false
            referencedRelation: "aparelho"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aparelho_sessao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aparelho_sessao_gerente_id_fkey"
            columns: ["gerente_id"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      autorizacao: {
        Row: {
          acao: string
          consumida_em: string | null
          criado_em: string
          criado_por: string | null
          documento_id: string | null
          documento_tipo: string | null
          empresa_id: string
          gerente_id: string
          id: string
          motivo: string
          solicitante_id: string
        }
        ComputedFields: never
        Insert: {
          acao: string
          consumida_em?: string | null
          criado_em?: string
          criado_por?: string | null
          documento_id?: string | null
          documento_tipo?: string | null
          empresa_id: string
          gerente_id: string
          id?: string
          motivo: string
          solicitante_id: string
        }
        Update: {
          acao?: string
          consumida_em?: string | null
          criado_em?: string
          criado_por?: string | null
          documento_id?: string | null
          documento_tipo?: string | null
          empresa_id?: string
          gerente_id?: string
          id?: string
          motivo?: string
          solicitante_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "autorizacao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "autorizacao_gerente_id_fkey"
            columns: ["gerente_id"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "autorizacao_solicitante_id_fkey"
            columns: ["solicitante_id"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      balanco: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          finalizado_em: string | null
          finalizado_por: string | null
          id: string
          local_id: string
          numero: number
          observacao: string | null
          status: string
          tipo: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          finalizado_em?: string | null
          finalizado_por?: string | null
          id?: string
          local_id: string
          numero: number
          observacao?: string | null
          status?: string
          tipo: string
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          finalizado_em?: string | null
          finalizado_por?: string | null
          id?: string
          local_id?: string
          numero?: number
          observacao?: string | null
          status?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "balanco_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "balanco_empresa_id_local_id_fkey"
            columns: ["empresa_id", "local_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      balanco_item: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          balanco_id: string
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          quantidade_contada: number
          saldo_sistema: number | null
          sku_id: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          balanco_id: string
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          quantidade_contada: number
          saldo_sistema?: number | null
          sku_id: string
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          balanco_id?: string
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          quantidade_contada?: number
          saldo_sistema?: number | null
          sku_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "balanco_item_empresa_id_balanco_id_fkey"
            columns: ["empresa_id", "balanco_id"]
            isOneToOne: false
            referencedRelation: "balanco"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "balanco_item_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      caixa: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          local_id: string
          nome: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          local_id: string
          nome: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          local_id?: string
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "caixa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_empresa_id_local_id_fkey"
            columns: ["empresa_id", "local_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      caixa_fechamento: {
        Row: {
          autorizacao_reabertura_id: string | null
          criado_em: string
          criado_por: string | null
          diferenca: number
          empresa_id: string
          id: string
          reaberto_em: string | null
          sessao_id: string
          valor_contado: number
          valor_esperado: number
          vigente: boolean
        }
        ComputedFields: never
        Insert: {
          autorizacao_reabertura_id?: string | null
          criado_em?: string
          criado_por?: string | null
          diferenca: number
          empresa_id: string
          id?: string
          reaberto_em?: string | null
          sessao_id: string
          valor_contado: number
          valor_esperado: number
          vigente?: boolean
        }
        Update: {
          autorizacao_reabertura_id?: string | null
          criado_em?: string
          criado_por?: string | null
          diferenca?: number
          empresa_id?: string
          id?: string
          reaberto_em?: string | null
          sessao_id?: string
          valor_contado?: number
          valor_esperado?: number
          vigente?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "caixa_fechamento_autorizacao_reabertura_id_fkey"
            columns: ["autorizacao_reabertura_id"]
            isOneToOne: false
            referencedRelation: "autorizacao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_fechamento_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_fechamento_empresa_id_sessao_id_fkey"
            columns: ["empresa_id", "sessao_id"]
            isOneToOne: false
            referencedRelation: "caixa_sessao"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      caixa_movimento: {
        Row: {
          autorizacao_id: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          observacao: string | null
          sessao_id: string
          tipo: string
          valor: number
          venda_id: string | null
        }
        ComputedFields: never
        Insert: {
          autorizacao_id?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          observacao?: string | null
          sessao_id: string
          tipo: string
          valor: number
          venda_id?: string | null
        }
        Update: {
          autorizacao_id?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          observacao?: string | null
          sessao_id?: string
          tipo?: string
          valor?: number
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "caixa_movimento_autorizacao_id_fkey"
            columns: ["autorizacao_id"]
            isOneToOne: false
            referencedRelation: "autorizacao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimento_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimento_empresa_id_sessao_id_fkey"
            columns: ["empresa_id", "sessao_id"]
            isOneToOne: false
            referencedRelation: "caixa_sessao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "caixa_movimento_venda_fk"
            columns: ["empresa_id", "venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      caixa_sessao: {
        Row: {
          aberta_em: string
          aberta_por: string
          atualizado_em: string | null
          atualizado_por: string | null
          caixa_id: string
          criado_em: string
          criado_por: string | null
          empresa_id: string
          fechada_em: string | null
          fechada_por: string | null
          id: string
          numero: number
          reaberturas: number
          status: string
          valor_abertura: number
        }
        ComputedFields: never
        Insert: {
          aberta_em?: string
          aberta_por: string
          atualizado_em?: string | null
          atualizado_por?: string | null
          caixa_id: string
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          fechada_em?: string | null
          fechada_por?: string | null
          id?: string
          numero: number
          reaberturas?: number
          status?: string
          valor_abertura: number
        }
        Update: {
          aberta_em?: string
          aberta_por?: string
          atualizado_em?: string | null
          atualizado_por?: string | null
          caixa_id?: string
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          fechada_em?: string | null
          fechada_por?: string | null
          id?: string
          numero?: number
          reaberturas?: number
          status?: string
          valor_abertura?: number
        }
        Relationships: [
          {
            foreignKeyName: "caixa_sessao_aberta_por_fkey"
            columns: ["aberta_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_sessao_empresa_id_caixa_id_fkey"
            columns: ["empresa_id", "caixa_id"]
            isOneToOne: false
            referencedRelation: "caixa"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "caixa_sessao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_sessao_fechada_por_fkey"
            columns: ["fechada_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      categoria: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          codigo: string
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          nome: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo: string
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          nome: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo?: string
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "categoria_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      categoria_tamanho: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          categoria_id: string
          criado_em: string
          criado_por: string | null
          empresa_id: string
          tamanho_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          categoria_id: string
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          tamanho_id: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          categoria_id?: string
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          tamanho_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "categoria_tamanho_empresa_id_categoria_id_fkey"
            columns: ["empresa_id", "categoria_id"]
            isOneToOne: false
            referencedRelation: "categoria"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "categoria_tamanho_empresa_id_tamanho_id_fkey"
            columns: ["empresa_id", "tamanho_id"]
            isOneToOne: false
            referencedRelation: "tamanho"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      cliente: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          cpf: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          nome: string
          telefone: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          cpf?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          nome: string
          telefone?: string | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          cpf?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          nome?: string
          telefone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cliente_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      colecao: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          nome: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          nome: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "colecao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      contador: {
        Row: {
          chave: string
          empresa_id: string
          valor: number
        }
        ComputedFields: never
        Insert: {
          chave: string
          empresa_id: string
          valor: number
        }
        Update: {
          chave?: string
          empresa_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "contador_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      cor: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          codigo: string
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          nome: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo: string
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          nome: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo?: string
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "cor_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      devolucao: {
        Row: {
          autorizacao_id: string
          cliente_id: string
          criado_em: string
          criado_por: string | null
          empresa_id: string
          fora_do_prazo: boolean
          id: string
          motivo: string
          numero: number
          realizada_por: string
          reembolso: string
          sessao_id: string | null
          valor_total: number
          venda_id: string
        }
        ComputedFields: never
        Insert: {
          autorizacao_id: string
          cliente_id: string
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          fora_do_prazo?: boolean
          id?: string
          motivo: string
          numero: number
          realizada_por: string
          reembolso: string
          sessao_id?: string | null
          valor_total: number
          venda_id: string
        }
        Update: {
          autorizacao_id?: string
          cliente_id?: string
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          fora_do_prazo?: boolean
          id?: string
          motivo?: string
          numero?: number
          realizada_por?: string
          reembolso?: string
          sessao_id?: string | null
          valor_total?: number
          venda_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "devolucao_autorizacao_id_fkey"
            columns: ["autorizacao_id"]
            isOneToOne: false
            referencedRelation: "autorizacao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucao_empresa_id_cliente_id_fkey"
            columns: ["empresa_id", "cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "devolucao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucao_empresa_id_sessao_id_fkey"
            columns: ["empresa_id", "sessao_id"]
            isOneToOne: false
            referencedRelation: "caixa_sessao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "devolucao_empresa_id_venda_id_fkey"
            columns: ["empresa_id", "venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "devolucao_realizada_por_fkey"
            columns: ["realizada_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      devolucao_item: {
        Row: {
          criado_em: string
          criado_por: string | null
          destino: string
          devolucao_id: string
          empresa_id: string
          id: string
          quantidade: number
          sku_id: string
          valor_total: number
          valor_unit: number
          venda_item_id: string
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          destino: string
          devolucao_id: string
          empresa_id: string
          id?: string
          quantidade: number
          sku_id: string
          valor_total: number
          valor_unit: number
          venda_item_id: string
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          destino?: string
          devolucao_id?: string
          empresa_id?: string
          id?: string
          quantidade?: number
          sku_id?: string
          valor_total?: number
          valor_unit?: number
          venda_item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "devolucao_item_empresa_id_devolucao_id_fkey"
            columns: ["empresa_id", "devolucao_id"]
            isOneToOne: false
            referencedRelation: "devolucao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "devolucao_item_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "devolucao_item_venda_item_id_fkey"
            columns: ["venda_item_id"]
            isOneToOne: false
            referencedRelation: "venda_item"
            referencedColumns: ["id"]
          },
        ]
      }
      empresa: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          autorizacao_validade_min: number
          caixa_abre: string | null
          caixa_fecha: string | null
          codigo: number
          criado_em: string
          criado_por: string | null
          devolucao_em_dinheiro: boolean
          estoque_baixo_qtd: number
          id: string
          login_user_id: string | null
          login_usuario: string | null
          nome: string
          parcelas_max: number
          pin_bloqueio_min: number
          pin_max_erros: number
          prazo_troca_dias: number
          qtd_confirmacao: number
          sigla: string
          validade_vale_troca_dias: number
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          autorizacao_validade_min?: number
          caixa_abre?: string | null
          caixa_fecha?: string | null
          codigo?: number
          criado_em?: string
          criado_por?: string | null
          devolucao_em_dinheiro?: boolean
          estoque_baixo_qtd?: number
          id?: string
          login_user_id?: string | null
          login_usuario?: string | null
          nome: string
          parcelas_max?: number
          pin_bloqueio_min?: number
          pin_max_erros?: number
          prazo_troca_dias?: number
          qtd_confirmacao?: number
          sigla: string
          validade_vale_troca_dias?: number
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          autorizacao_validade_min?: number
          caixa_abre?: string | null
          caixa_fecha?: string | null
          codigo?: number
          criado_em?: string
          criado_por?: string | null
          devolucao_em_dinheiro?: boolean
          estoque_baixo_qtd?: number
          id?: string
          login_user_id?: string | null
          login_usuario?: string | null
          nome?: string
          parcelas_max?: number
          pin_bloqueio_min?: number
          pin_max_erros?: number
          prazo_troca_dias?: number
          qtd_confirmacao?: number
          sigla?: string
          validade_vale_troca_dias?: number
        }
        Relationships: []
      }
      entrada: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          cancelada_em: string | null
          cancelada_por: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          finalizada_em: string | null
          finalizada_por: string | null
          fornecedor_id: string | null
          id: string
          local_id: string
          motivo_cancelamento: string | null
          nota_fiscal: string | null
          numero: number
          observacao: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          cancelada_em?: string | null
          cancelada_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          finalizada_em?: string | null
          finalizada_por?: string | null
          fornecedor_id?: string | null
          id?: string
          local_id: string
          motivo_cancelamento?: string | null
          nota_fiscal?: string | null
          numero: number
          observacao?: string | null
          status?: string
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          cancelada_em?: string | null
          cancelada_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          finalizada_em?: string | null
          finalizada_por?: string | null
          fornecedor_id?: string | null
          id?: string
          local_id?: string
          motivo_cancelamento?: string | null
          nota_fiscal?: string | null
          numero?: number
          observacao?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "entrada_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entrada_empresa_id_fornecedor_id_fkey"
            columns: ["empresa_id", "fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedor"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "entrada_empresa_id_local_id_fkey"
            columns: ["empresa_id", "local_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      entrada_item: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          criado_em: string
          criado_por: string | null
          custo_unit: number
          empresa_id: string
          entrada_id: string
          id: string
          quantidade: number
          sku_id: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          custo_unit: number
          empresa_id: string
          entrada_id: string
          id?: string
          quantidade: number
          sku_id: string
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          custo_unit?: number
          empresa_id?: string
          entrada_id?: string
          id?: string
          quantidade?: number
          sku_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entrada_item_empresa_id_entrada_id_fkey"
            columns: ["empresa_id", "entrada_id"]
            isOneToOne: false
            referencedRelation: "entrada"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "entrada_item_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      fornecedor: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          criado_em: string
          criado_por: string | null
          documento: string | null
          empresa_id: string
          id: string
          nome: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          documento?: string | null
          empresa_id: string
          id?: string
          nome: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          documento?: string | null
          empresa_id?: string
          id?: string
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "fornecedor_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      local: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          nome: string
          tipo: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          nome: string
          tipo: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          nome?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "local_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      movimento_estoque: {
        Row: {
          criado_em: string
          criado_por: string | null
          custo_unit: number | null
          documento_id: string | null
          documento_tipo: string | null
          empresa_id: string
          id: string
          local_id: string
          motivo: string | null
          observacao: string | null
          quantidade: number
          sku_id: string
          tipo: string
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          custo_unit?: number | null
          documento_id?: string | null
          documento_tipo?: string | null
          empresa_id: string
          id?: string
          local_id: string
          motivo?: string | null
          observacao?: string | null
          quantidade: number
          sku_id: string
          tipo: string
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          custo_unit?: number | null
          documento_id?: string | null
          documento_tipo?: string | null
          empresa_id?: string
          id?: string
          local_id?: string
          motivo?: string | null
          observacao?: string | null
          quantidade?: number
          sku_id?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "movimento_estoque_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_estoque_empresa_id_local_id_fkey"
            columns: ["empresa_id", "local_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "movimento_estoque_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      preco: {
        Row: {
          criado_em: string
          criado_por: string | null
          custo: number
          empresa_id: string
          fim: string | null
          id: string
          inicio: string
          preco_venda: number
          produto_id: string
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          custo: number
          empresa_id: string
          fim?: string | null
          id?: string
          inicio?: string
          preco_venda: number
          produto_id: string
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          custo?: number
          empresa_id?: string
          fim?: string | null
          id?: string
          inicio?: string
          preco_venda?: number
          produto_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "preco_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "preco_empresa_id_produto_id_fkey"
            columns: ["empresa_id", "produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      produto: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          categoria_id: string
          colecao_id: string | null
          criado_em: string
          criado_por: string | null
          descricao: string
          empresa_id: string
          fornecedor_id: string | null
          id: string
          referencia: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          categoria_id: string
          colecao_id?: string | null
          criado_em?: string
          criado_por?: string | null
          descricao: string
          empresa_id: string
          fornecedor_id?: string | null
          id?: string
          referencia: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          categoria_id?: string
          colecao_id?: string | null
          criado_em?: string
          criado_por?: string | null
          descricao?: string
          empresa_id?: string
          fornecedor_id?: string | null
          id?: string
          referencia?: string
        }
        Relationships: [
          {
            foreignKeyName: "produto_empresa_id_categoria_id_fkey"
            columns: ["empresa_id", "categoria_id"]
            isOneToOne: false
            referencedRelation: "categoria"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "produto_empresa_id_colecao_id_fkey"
            columns: ["empresa_id", "colecao_id"]
            isOneToOne: false
            referencedRelation: "colecao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "produto_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_empresa_id_fornecedor_id_fkey"
            columns: ["empresa_id", "fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedor"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      produto_foto: {
        Row: {
          ativo: boolean
          caminho: string
          cor_id: string
          criado_em: string
          criado_por: string | null
          desativado_em: string | null
          empresa_id: string
          id: string
          produto_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          caminho: string
          cor_id: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          empresa_id: string
          id?: string
          produto_id: string
        }
        Update: {
          ativo?: boolean
          caminho?: string
          cor_id?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          empresa_id?: string
          id?: string
          produto_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "produto_foto_empresa_id_cor_id_fkey"
            columns: ["empresa_id", "cor_id"]
            isOneToOne: false
            referencedRelation: "cor"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "produto_foto_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_foto_empresa_id_produto_id_fkey"
            columns: ["empresa_id", "produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      sku: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          codigo_sku: string
          cor_id: string
          criado_em: string
          criado_por: string | null
          ean: string
          empresa_id: string
          id: string
          produto_id: string
          tamanho_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo_sku: string
          cor_id: string
          criado_em?: string
          criado_por?: string | null
          ean: string
          empresa_id: string
          id?: string
          produto_id: string
          tamanho_id: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo_sku?: string
          cor_id?: string
          criado_em?: string
          criado_por?: string | null
          ean?: string
          empresa_id?: string
          id?: string
          produto_id?: string
          tamanho_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sku_empresa_id_cor_id_fkey"
            columns: ["empresa_id", "cor_id"]
            isOneToOne: false
            referencedRelation: "cor"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "sku_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sku_empresa_id_produto_id_fkey"
            columns: ["empresa_id", "produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "sku_empresa_id_tamanho_id_fkey"
            columns: ["empresa_id", "tamanho_id"]
            isOneToOne: false
            referencedRelation: "tamanho"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      sku_codigo_barras: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          codigo: string
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          sku_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo: string
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          sku_id: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo?: string
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          sku_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sku_codigo_barras_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sku_codigo_barras_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      tamanho: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          nome: string
          ordem: number
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          nome: string
          ordem?: number
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          nome?: string
          ordem?: number
        }
        Relationships: [
          {
            foreignKeyName: "tamanho_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      terminal: {
        Row: {
          aparelho_id: string | null
          ativado_por: string | null
          ativo: boolean
          caixa_id: string
          criado_em: string
          criado_por: string | null
          desativado_em: string | null
          desativado_por: string | null
          empresa_id: string
          id: string
          operador_desde: string | null
          operador_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          aparelho_id?: string | null
          ativado_por?: string | null
          ativo?: boolean
          caixa_id: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          desativado_por?: string | null
          empresa_id: string
          id?: string
          operador_desde?: string | null
          operador_id?: string | null
          user_id?: string | null
        }
        Update: {
          aparelho_id?: string | null
          ativado_por?: string | null
          ativo?: boolean
          caixa_id?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          desativado_por?: string | null
          empresa_id?: string
          id?: string
          operador_desde?: string | null
          operador_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "terminal_aparelho_id_fkey"
            columns: ["aparelho_id"]
            isOneToOne: false
            referencedRelation: "aparelho"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_ativado_por_fkey"
            columns: ["ativado_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_desativado_por_fkey"
            columns: ["desativado_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_empresa_id_caixa_id_fkey"
            columns: ["empresa_id", "caixa_id"]
            isOneToOne: false
            referencedRelation: "caixa"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "terminal_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_operador_id_fkey"
            columns: ["operador_id"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      terminal_convite: {
        Row: {
          caixa_id: string
          criado_em: string
          criado_por: string
          empresa_id: string
          expira_em: string
          id: string
          token_hash: string
          usado_em: string | null
        }
        ComputedFields: never
        Insert: {
          caixa_id: string
          criado_em?: string
          criado_por: string
          empresa_id: string
          expira_em?: string
          id?: string
          token_hash: string
          usado_em?: string | null
        }
        Update: {
          caixa_id?: string
          criado_em?: string
          criado_por?: string
          empresa_id?: string
          expira_em?: string
          id?: string
          token_hash?: string
          usado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "terminal_convite_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "terminal_convite_empresa_id_caixa_id_fkey"
            columns: ["empresa_id", "caixa_id"]
            isOneToOne: false
            referencedRelation: "caixa"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "terminal_convite_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      transferencia: {
        Row: {
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          local_destino_id: string
          local_origem_id: string
          numero: number
          observacao: string | null
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          local_destino_id: string
          local_origem_id: string
          numero: number
          observacao?: string | null
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          local_destino_id?: string
          local_origem_id?: string
          numero?: number
          observacao?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transferencia_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_empresa_id_local_destino_id_fkey"
            columns: ["empresa_id", "local_destino_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "transferencia_empresa_id_local_origem_id_fkey"
            columns: ["empresa_id", "local_origem_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      transferencia_item: {
        Row: {
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          quantidade: number
          sku_id: string
          transferencia_id: string
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          quantidade: number
          sku_id: string
          transferencia_id: string
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          quantidade?: number
          sku_id?: string
          transferencia_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transferencia_item_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "transferencia_item_empresa_id_transferencia_id_fkey"
            columns: ["empresa_id", "transferencia_id"]
            isOneToOne: false
            referencedRelation: "transferencia"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      usuario_empresa: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          atualizado_por: string | null
          codigo_vendedor: string | null
          criado_em: string
          criado_por: string | null
          desconto_max_pct: number
          eh_admin: boolean
          empresa_id: string
          id: string
          nome: string
          perfil: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo_vendedor?: string | null
          criado_em?: string
          criado_por?: string | null
          desconto_max_pct?: number
          eh_admin?: boolean
          empresa_id: string
          id?: string
          nome: string
          perfil: string
          user_id?: string | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          atualizado_por?: string | null
          codigo_vendedor?: string | null
          criado_em?: string
          criado_por?: string | null
          desconto_max_pct?: number
          eh_admin?: boolean
          empresa_id?: string
          id?: string
          nome?: string
          perfil?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "usuario_empresa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      usuario_pin: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          bloqueado_ate: string | null
          criado_em: string
          criado_por: string | null
          erros_seguidos: number
          pin_hash: string
          usuario_empresa_id: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          bloqueado_ate?: string | null
          criado_em?: string
          criado_por?: string | null
          erros_seguidos?: number
          pin_hash: string
          usuario_empresa_id: string
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          bloqueado_ate?: string | null
          criado_em?: string
          criado_por?: string | null
          erros_seguidos?: number
          pin_hash?: string
          usuario_empresa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usuario_pin_usuario_empresa_id_fkey"
            columns: ["usuario_empresa_id"]
            isOneToOne: true
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      vale_movimento: {
        Row: {
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          tipo: string
          vale_id: string
          valor: number
          venda_id: string | null
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          tipo: string
          vale_id: string
          valor: number
          venda_id?: string | null
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          tipo?: string
          vale_id?: string
          valor?: number
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vale_movimento_empresa_id_vale_id_fkey"
            columns: ["empresa_id", "vale_id"]
            isOneToOne: false
            referencedRelation: "vale_saldo"
            referencedColumns: ["empresa_id", "vale_id"]
          },
          {
            foreignKeyName: "vale_movimento_empresa_id_vale_id_fkey"
            columns: ["empresa_id", "vale_id"]
            isOneToOne: false
            referencedRelation: "vale_troca"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "vale_movimento_empresa_id_venda_id_fkey"
            columns: ["empresa_id", "venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      vale_troca: {
        Row: {
          cliente_id: string
          codigo: string
          criado_em: string
          criado_por: string | null
          devolucao_id: string
          empresa_id: string
          id: string
          validade: string
          valor_inicial: number
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          codigo: string
          criado_em?: string
          criado_por?: string | null
          devolucao_id: string
          empresa_id: string
          id?: string
          validade: string
          valor_inicial: number
        }
        Update: {
          cliente_id?: string
          codigo?: string
          criado_em?: string
          criado_por?: string | null
          devolucao_id?: string
          empresa_id?: string
          id?: string
          validade?: string
          valor_inicial?: number
        }
        Relationships: [
          {
            foreignKeyName: "vale_troca_empresa_id_cliente_id_fkey"
            columns: ["empresa_id", "cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "vale_troca_empresa_id_devolucao_id_fkey"
            columns: ["empresa_id", "devolucao_id"]
            isOneToOne: false
            referencedRelation: "devolucao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "vale_troca_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      venda: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          canal: string
          cancelada_em: string | null
          cancelada_por: string | null
          cancelamento_sessao_id: string | null
          cliente_id: string | null
          codigo: string
          criado_em: string
          criado_por: string | null
          desconto_autorizado_pct: number | null
          desconto_itens: number
          desconto_venda: number
          desconto_venda_informado: number | null
          desconto_venda_modo: string | null
          empresa_id: string
          finalizada_em: string | null
          finalizada_por: string | null
          id: string
          local_id: string
          motivo_cancelamento: string | null
          numero: number
          sessao_id: string
          status: string
          terminal_id: string | null
          total: number
          troco: number
          valor_bruto: number
          vendedor_id: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          canal: string
          cancelada_em?: string | null
          cancelada_por?: string | null
          cancelamento_sessao_id?: string | null
          cliente_id?: string | null
          codigo: string
          criado_em?: string
          criado_por?: string | null
          desconto_autorizado_pct?: number | null
          desconto_itens?: number
          desconto_venda?: number
          desconto_venda_informado?: number | null
          desconto_venda_modo?: string | null
          empresa_id: string
          finalizada_em?: string | null
          finalizada_por?: string | null
          id?: string
          local_id: string
          motivo_cancelamento?: string | null
          numero: number
          sessao_id: string
          status?: string
          terminal_id?: string | null
          total?: number
          troco?: number
          valor_bruto?: number
          vendedor_id: string
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          canal?: string
          cancelada_em?: string | null
          cancelada_por?: string | null
          cancelamento_sessao_id?: string | null
          cliente_id?: string | null
          codigo?: string
          criado_em?: string
          criado_por?: string | null
          desconto_autorizado_pct?: number | null
          desconto_itens?: number
          desconto_venda?: number
          desconto_venda_informado?: number | null
          desconto_venda_modo?: string | null
          empresa_id?: string
          finalizada_em?: string | null
          finalizada_por?: string | null
          id?: string
          local_id?: string
          motivo_cancelamento?: string | null
          numero?: number
          sessao_id?: string
          status?: string
          terminal_id?: string | null
          total?: number
          troco?: number
          valor_bruto?: number
          vendedor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venda_cancelada_por_fkey"
            columns: ["cancelada_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_empresa_id_cancelamento_sessao_id_fkey"
            columns: ["empresa_id", "cancelamento_sessao_id"]
            isOneToOne: false
            referencedRelation: "caixa_sessao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "venda_empresa_id_cliente_id_fkey"
            columns: ["empresa_id", "cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "venda_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_empresa_id_local_id_fkey"
            columns: ["empresa_id", "local_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "venda_empresa_id_sessao_id_fkey"
            columns: ["empresa_id", "sessao_id"]
            isOneToOne: false
            referencedRelation: "caixa_sessao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "venda_finalizada_por_fkey"
            columns: ["finalizada_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_terminal_fk"
            columns: ["empresa_id", "terminal_id"]
            isOneToOne: false
            referencedRelation: "terminal"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "venda_vendedor_id_fkey"
            columns: ["vendedor_id"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
        ]
      }
      venda_item: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          cancelado_em: string | null
          cancelado_por: string | null
          cancelamento_autorizacao_id: string | null
          criado_em: string
          criado_por: string | null
          custo_unit: number
          desconto_informado: number | null
          desconto_modo: string | null
          desconto_valor: number
          empresa_id: string
          id: string
          preco_unit: number
          quantidade: number
          sem_saldo_autorizacao_id: string | null
          sequencia: number
          sku_id: string
          status: string
          valor_bruto: number
          venda_id: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          cancelado_em?: string | null
          cancelado_por?: string | null
          cancelamento_autorizacao_id?: string | null
          criado_em?: string
          criado_por?: string | null
          custo_unit: number
          desconto_informado?: number | null
          desconto_modo?: string | null
          desconto_valor?: number
          empresa_id: string
          id?: string
          preco_unit: number
          quantidade: number
          sem_saldo_autorizacao_id?: string | null
          sequencia: number
          sku_id: string
          status?: string
          valor_bruto: number
          venda_id: string
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          cancelado_em?: string | null
          cancelado_por?: string | null
          cancelamento_autorizacao_id?: string | null
          criado_em?: string
          criado_por?: string | null
          custo_unit?: number
          desconto_informado?: number | null
          desconto_modo?: string | null
          desconto_valor?: number
          empresa_id?: string
          id?: string
          preco_unit?: number
          quantidade?: number
          sem_saldo_autorizacao_id?: string | null
          sequencia?: number
          sku_id?: string
          status?: string
          valor_bruto?: number
          venda_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venda_item_cancelado_por_fkey"
            columns: ["cancelado_por"]
            isOneToOne: false
            referencedRelation: "usuario_empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_item_cancelamento_autorizacao_id_fkey"
            columns: ["cancelamento_autorizacao_id"]
            isOneToOne: false
            referencedRelation: "autorizacao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_item_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "venda_item_empresa_id_venda_id_fkey"
            columns: ["empresa_id", "venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "venda_item_sem_saldo_autorizacao_id_fkey"
            columns: ["sem_saldo_autorizacao_id"]
            isOneToOne: false
            referencedRelation: "autorizacao"
            referencedColumns: ["id"]
          },
        ]
      }
      venda_pagamento: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          forma: string
          id: string
          parcelas: number
          status: string
          vale_id: string | null
          valor: number
          venda_id: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          forma: string
          id?: string
          parcelas?: number
          status?: string
          vale_id?: string | null
          valor: number
          venda_id: string
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          forma?: string
          id?: string
          parcelas?: number
          status?: string
          vale_id?: string | null
          valor?: number
          venda_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venda_pagamento_empresa_id_venda_id_fkey"
            columns: ["empresa_id", "venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "venda_pagamento_vale_fk"
            columns: ["empresa_id", "vale_id"]
            isOneToOne: false
            referencedRelation: "vale_saldo"
            referencedColumns: ["empresa_id", "vale_id"]
          },
          {
            foreignKeyName: "venda_pagamento_vale_fk"
            columns: ["empresa_id", "vale_id"]
            isOneToOne: false
            referencedRelation: "vale_troca"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
    }
    Views: {
      estoque_consulta: {
        Row: {
          codigo_sku: string | null
          cor: string | null
          descricao: string | null
          ean: string | null
          empresa_id: string | null
          local: string | null
          local_id: string | null
          referencia: string | null
          saldo: number | null
          sku_id: string | null
          tamanho: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "movimento_estoque_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_estoque_empresa_id_local_id_fkey"
            columns: ["empresa_id", "local_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "movimento_estoque_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      preco_vigente: {
        Row: {
          empresa_id: string | null
          inicio: string | null
          preco_venda: number | null
          produto_id: string | null
        }
        ComputedFields: never
        Insert: {
          empresa_id?: string | null
          inicio?: string | null
          preco_venda?: number | null
          produto_id?: string | null
        }
        Update: {
          empresa_id?: string | null
          inicio?: string | null
          preco_venda?: number | null
          produto_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "preco_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "preco_empresa_id_produto_id_fkey"
            columns: ["empresa_id", "produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      saldo_estoque: {
        Row: {
          empresa_id: string | null
          local_id: string | null
          saldo: number | null
          sku_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "movimento_estoque_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_estoque_empresa_id_local_id_fkey"
            columns: ["empresa_id", "local_id"]
            isOneToOne: false
            referencedRelation: "local"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "movimento_estoque_empresa_id_sku_id_fkey"
            columns: ["empresa_id", "sku_id"]
            isOneToOne: false
            referencedRelation: "sku"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      vale_saldo: {
        Row: {
          cliente: string | null
          cliente_id: string | null
          codigo: string | null
          empresa_id: string | null
          saldo: number | null
          telefone: string | null
          vale_id: string | null
          validade: string | null
          valor_inicial: number | null
          vencido: boolean | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "vale_troca_empresa_id_cliente_id_fkey"
            columns: ["empresa_id", "cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "vale_troca_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      abrir_balanco: {
        Args: { p_local_id: string; p_observacao?: string; p_tipo: string }
        Returns: string
      }
      abrir_caixa: {
        Args: { p_caixa_id: string; p_valor_abertura: number }
        Returns: string
      }
      abrir_venda: {
        Args: { p_canal?: string; p_cliente_id?: string; p_sessao_id: string }
        Returns: string
      }
      acesso_travado: { Args: { p_aparelho_id: string }; Returns: boolean }
      adicionar_usuario: {
        Args: {
          p_desconto_max_pct: number
          p_email: string
          p_empresa_id: string
          p_nome: string
          p_perfil: string
        }
        Returns: string
      }
      admin_sincronizar: { Args: Record<PropertyKey, never>; Returns: number }
      ajustar_estoque: {
        Args: {
          p_local_id: string
          p_motivo: string
          p_observacao?: string
          p_quantidade: number
          p_sku_id: string
        }
        Returns: string
      }
      alterar_usuario: {
        Args: {
          p_ativo: boolean
          p_desconto_max_pct: number
          p_nome: string
          p_perfil: string
          p_usuario_id: string
        }
        Returns: undefined
      }
      alterar_venda: {
        Args: { p_canal: string; p_cliente_id: string; p_venda_id: string }
        Returns: undefined
      }
      aparelho_sessao_atual: {
        Args: Record<PropertyKey, never>
        Returns: {
          aparelho_id: string
          conectado_em: string
          empresa_id: string
          gerente_id: string | null
          gestao_ate: string | null
          modo: string | null
          session_id: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "aparelho_sessao"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      aplicar_desconto_item: {
        Args: {
          p_autorizacao_id?: string
          p_item_id: string
          p_modo: string
          p_valor: number
        }
        Returns: undefined
      }
      aplicar_desconto_venda: {
        Args: {
          p_autorizacao_id?: string
          p_modo: string
          p_valor: number
          p_venda_id: string
        }
        Returns: undefined
      }
      assumir_venda: { Args: { p_venda_id: string }; Returns: undefined }
      autorizar_com_pin: {
        Args: {
          p_acao: string
          p_documento_id?: string
          p_documento_tipo?: string
          p_gerente_id: string
          p_motivo: string
          p_pin: string
        }
        Returns: Json
      }
      autorizar_como_gerente: {
        Args: {
          p_acao: string
          p_documento_id?: string
          p_documento_tipo?: string
          p_empresa_id: string
          p_motivo: string
        }
        Returns: Json
      }
      buscar_sku: {
        Args: { p_codigo: string; p_empresa_id: string }
        Returns: string
      }
      cadastrar_gerente: {
        Args: { p_empresa_id: string; p_nome: string; p_pin: string }
        Returns: Json
      }
      cadastrar_vendedor: {
        Args: {
          p_desconto_max_pct?: number
          p_empresa_id: string
          p_nome: string
        }
        Returns: Json
      }
      caixa_dinheiro_esperado: {
        Args: { p_sessao_id: string }
        Returns: number
      }
      caixa_no_horario: { Args: { p_empresa_id: string }; Returns: boolean }
      cancelar_balanco: { Args: { p_balanco_id: string }; Returns: undefined }
      cancelar_entrada: {
        Args: { p_entrada_id: string; p_motivo: string }
        Returns: undefined
      }
      cancelar_item: {
        Args: { p_autorizacao_id?: string; p_item_id: string }
        Returns: undefined
      }
      cancelar_pagamento: {
        Args: { p_pagamento_id: string }
        Returns: undefined
      }
      cancelar_venda: {
        Args: {
          p_autorizacao_id?: string
          p_motivo: string
          p_sessao_devolucao_id?: string
          p_venda_id: string
        }
        Returns: undefined
      }
      conferir_meu_pin: {
        Args: { p_empresa_id: string; p_pin: string }
        Returns: Json
      }
      conferir_venda_do_aparelho: {
        Args: { p_terminal_id: string }
        Returns: undefined
      }
      consumir_autorizacao: {
        Args: {
          p_acao: string
          p_autorizacao_id: string
          p_documento_id: string
          p_documento_tipo: string
          p_empresa_id: string
        }
        Returns: undefined
      }
      criar_empresa: {
        Args: {
          p_email_gerente: string
          p_nome: string
          p_nome_gerente: string
          p_sigla?: string
        }
        Returns: string
      }
      criar_entrada: {
        Args: {
          p_fornecedor_id?: string
          p_local_id: string
          p_nota_fiscal?: string
          p_observacao?: string
        }
        Returns: string
      }
      criar_produto: {
        Args: {
          p_categoria_id: string
          p_colecao_id?: string
          p_descricao: string
          p_fornecedor_id?: string
        }
        Returns: string
      }
      custo_vigente: { Args: { p_produto_id: string }; Returns: number }
      definir_foto_produto: {
        Args: { p_caminho: string; p_cor_id: string; p_produto_id: string }
        Returns: string
      }
      definir_grade: {
        Args: { p_categoria_id: string; p_tamanho_ids: string[] }
        Returns: undefined
      }
      definir_horario_caixa: {
        Args: { p_abre: string; p_empresa_id: string; p_fecha: string }
        Returns: undefined
      }
      definir_login_loja: {
        Args: { p_empresa_id: string; p_usuario: string }
        Returns: undefined
      }
      definir_meu_pin: {
        Args: { p_empresa_id: string; p_pin: string; p_pin_atual?: string }
        Returns: Json
      }
      definir_preco: {
        Args: { p_custo: number; p_preco_venda: number; p_produto_id: string }
        Returns: string
      }
      desativar_terminal: { Args: { p_caixa_id: string }; Returns: undefined }
      descartar_vendas_vazias: {
        Args: { p_motivo: string; p_sessao_id: string }
        Returns: number
      }
      desligar_aparelho: { Args: { p_aparelho_id: string }; Returns: undefined }
      desvincular_aparelho: {
        Args: { p_aparelho_id: string }
        Returns: undefined
      }
      ean13_digito: { Args: { p_12: string }; Returns: number }
      eh_gerente: { Args: { p_empresa_id: string }; Returns: boolean }
      email_da_loja: { Args: { p_usuario: string }; Returns: string }
      empresas_do_usuario: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      entrar_caixa: { Args: Record<PropertyKey, never>; Returns: Json }
      entrar_gestao: {
        Args: { p_gerente_id: string; p_pin: string }
        Returns: Json
      }
      escolher_caixa: { Args: { p_caixa_id: string }; Returns: Json }
      fechar_caixa: {
        Args: {
          p_autorizacao_id?: string
          p_dinheiro_contado: number
          p_sessao_id: string
        }
        Returns: number
      }
      finalizar_balanco: { Args: { p_balanco_id: string }; Returns: Json }
      finalizar_entrada: { Args: { p_entrada_id: string }; Returns: Json }
      finalizar_venda: { Args: { p_venda_id: string }; Returns: Json }
      gerar_codigo_vale: { Args: Record<PropertyKey, never>; Returns: string }
      gerar_codigo_venda: { Args: { p_empresa_id: string }; Returns: string }
      gerar_codigo_vendedor: { Args: { p_usuario_id: string }; Returns: string }
      gerar_skus: {
        Args: {
          p_cor_ids: string[]
          p_produto_id: string
          p_tamanho_ids: string[]
        }
        Returns: number
      }
      identificar_vendedor: { Args: { p_codigo: string }; Returns: Json }
      incluir_item: {
        Args: {
          p_autorizacao_sem_saldo?: string
          p_codigo: string
          p_confirmar_quantidade?: boolean
          p_quantidade?: number
          p_venda_id: string
        }
        Returns: string
      }
      liberar_aparelho: {
        Args: { p_gerente_id: string; p_nome: string; p_pin: string }
        Returns: Json
      }
      loja_do_login: { Args: Record<PropertyKey, never>; Returns: string }
      loja_estado: { Args: { p_nome?: string; p_token: string }; Returns: Json }
      manter_gestao: { Args: Record<PropertyKey, never>; Returns: Json }
      mensagem_horario_caixa: {
        Args: { p_empresa_id: string }
        Returns: string
      }
      meu_terminal: { Args: Record<PropertyKey, never>; Returns: Json }
      minha_venda_aberta: { Args: Record<PropertyKey, never>; Returns: Json }
      novo_codigo_vendedor: { Args: { p_empresa_id: string }; Returns: string }
      painel_gerente: {
        Args: { p_empresa_id: string; p_fim: string; p_inicio: string }
        Returns: Json
      }
      painel_resumo: {
        Args: { p_empresa_id: string; p_fim: string; p_ini: string }
        Returns: Json
      }
      pin_confere: {
        Args: { p_gerente_id: string; p_pin: string }
        Returns: Json
      }
      pode_gravar_foto: { Args: { p_caminho: string }; Returns: boolean }
      precos_com_custo: {
        Args: { p_empresa_id: string; p_somente_vigentes?: boolean }
        Returns: {
          custo: number
          fim: string
          inicio: string
          preco_venda: number
          produto_id: string
          referencia: string
        }[]
      }
      proximo_numero: {
        Args: { p_chave: string; p_empresa_id: string }
        Returns: number
      }
      reabrir_caixa: {
        Args: { p_autorizacao_id: string; p_sessao_id: string }
        Returns: undefined
      }
      recalcular_venda: { Args: { p_venda_id: string }; Returns: undefined }
      registrar_acesso: {
        Args: {
          p_aparelho_id: string
          p_detalhe?: string
          p_empresa_id: string
          p_ok: boolean
          p_tipo: string
          p_usuario_id?: string
        }
        Returns: undefined
      }
      registrar_contagem: {
        Args: {
          p_balanco_id: string
          p_quantidade: number
          p_sku_id: string
          p_somar?: boolean
        }
        Returns: number
      }
      registrar_devolucao: {
        Args: {
          p_autorizacao_id: string
          p_cliente_id?: string
          p_cliente_nome?: string
          p_cliente_telefone?: string
          p_itens: Json
          p_liberar_fora_prazo?: boolean
          p_motivo: string
          p_reembolso?: string
          p_sessao_id?: string
          p_venda_id: string
        }
        Returns: Json
      }
      registrar_movimento_caixa: {
        Args: {
          p_autorizacao_id: string
          p_observacao?: string
          p_sessao_id: string
          p_tipo: string
          p_valor: number
        }
        Returns: string
      }
      registrar_pagamento: {
        Args: {
          p_forma: string
          p_parcelas?: number
          p_vale_id?: string
          p_valor: number
          p_venda_id: string
        }
        Returns: string
      }
      registrar_sangria: {
        Args: {
          p_autorizacao_id: string
          p_observacao?: string
          p_sessao_id: string
          p_valor: number
        }
        Returns: string
      }
      registrar_suprimento: {
        Args: {
          p_autorizacao_id: string
          p_observacao?: string
          p_sessao_id: string
          p_valor: number
        }
        Returns: string
      }
      remover_foto_produto: {
        Args: { p_cor_id: string; p_produto_id: string }
        Returns: undefined
      }
      renomear_aparelho: {
        Args: { p_aparelho_id: string; p_nome: string }
        Returns: undefined
      }
      sair_ambiente: { Args: Record<PropertyKey, never>; Returns: undefined }
      sair_operador: { Args: Record<PropertyKey, never>; Returns: undefined }
      saldo_sku: {
        Args: { p_local_id: string; p_sku_id: string }
        Returns: number
      }
      saldo_vale: { Args: { p_vale_id: string }; Returns: number }
      salvar_item_entrada: {
        Args: {
          p_custo_unit: number
          p_entrada_id: string
          p_quantidade: number
          p_sku_id: string
        }
        Returns: undefined
      }
      semear_tamanhos_padrao: {
        Args: { p_empresa_id: string }
        Returns: undefined
      }
      sessao_jwt: { Args: Record<PropertyKey, never>; Returns: string }
      sou_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      tenho_pin: { Args: { p_empresa_id: string }; Returns: boolean }
      terminal_atual: {
        Args: Record<PropertyKey, never>
        Returns: {
          aparelho_id: string | null
          ativado_por: string | null
          ativo: boolean
          caixa_id: string
          criado_em: string
          criado_por: string | null
          desativado_em: string | null
          desativado_por: string | null
          empresa_id: string
          id: string
          operador_desde: string | null
          operador_id: string | null
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "terminal"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      tornar_admin: { Args: { p_email: string }; Returns: undefined }
      transferir: {
        Args: {
          p_itens: Json
          p_local_destino_id: string
          p_local_origem_id: string
          p_observacao?: string
        }
        Returns: string
      }
      travar_estoque: {
        Args: { p_local_id: string; p_sku_id: string }
        Returns: undefined
      }
      trocar_codigo_vendedor: {
        Args: { p_usuario_id: string }
        Returns: string
      }
      trocar_senha_loja: {
        Args: { p_empresa_id: string; p_nova_senha: string; p_pin: string }
        Returns: Json
      }
      usuario_atual: { Args: { p_empresa_id: string }; Returns: string }
      validar_caixa_do_terminal: {
        Args: { p_caixa_id: string }
        Returns: undefined
      }
      validar_gerente_local: { Args: { p_local_id: string }; Returns: string }
      validar_limite_desconto: {
        Args: { p_autorizacao_id: string; p_venda_id: string }
        Returns: undefined
      }
      venda_para_alterar: {
        Args: { p_status?: string; p_venda_id: string }
        Returns: {
          atualizado_em: string | null
          atualizado_por: string | null
          canal: string
          cancelada_em: string | null
          cancelada_por: string | null
          cancelamento_sessao_id: string | null
          cliente_id: string | null
          codigo: string
          criado_em: string
          criado_por: string | null
          desconto_autorizado_pct: number | null
          desconto_itens: number
          desconto_venda: number
          desconto_venda_informado: number | null
          desconto_venda_modo: string | null
          empresa_id: string
          finalizada_em: string | null
          finalizada_por: string | null
          id: string
          local_id: string
          motivo_cancelamento: string | null
          numero: number
          sessao_id: string
          status: string
          terminal_id: string | null
          total: number
          troco: number
          valor_bruto: number
          vendedor_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venda"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      vendas_em_aberto: {
        Args: Record<PropertyKey, never>
        Returns: {
          aparelho: string
          codigo: string
          criado_em: string
          deste_aparelho: boolean
          pecas: number
          total: number
          venda_id: string
          vendedor: string
        }[]
      }
      vincular_caixa: {
        Args: { p_aparelho_id: string; p_caixa_id: string }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
